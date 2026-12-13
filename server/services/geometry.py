"""Real 3D mesh parser (STL, OBJ, 3MF) and geometric printability analyzer."""

from __future__ import annotations

import math
import re
import struct
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import xml.etree.ElementTree as ET

import numpy as np

UNIT_TO_MM = {
    "micron": 0.001,
    "millimeter": 1.0,
    "centimeter": 10.0,
    "meter": 1000.0,
    "inch": 25.4,
    "foot": 304.8,
}


@dataclass
class ParsedMesh:
    triangles: np.ndarray  # shape (N, 3, 3), float64 mm
    source_unit: Optional[str]  # e.g. 'millimeter' for 3MF, None for unitless STL/OBJ
    parse_method: str
    triangle_count: int
    raw_dimensions_mm: Dict[str, float]


def _parse_stl_bytes(data: bytes) -> ParsedMesh:
    if len(data) < 15:
        raise ValueError("STL file is empty or truncated.")

    is_ascii = False
    if data[:5].lower() == b"solid":
        # Guard against binary STL whose 80-byte header happens to begin with "solid"
        if len(data) >= 84:
            expected_count = struct.unpack("<I", data[80:84])[0]
            expected_len = 84 + expected_count * 50
            if expected_len != len(data):
                is_ascii = b"facet" in data[:4096].lower()
        else:
            is_ascii = True

    if is_ascii:
        text = data.decode("utf-8", errors="ignore")
        nums = re.findall(
            r"vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)",
            text,
            flags=re.IGNORECASE,
        )
        if len(nums) < 3:
            raise ValueError("ASCII STL contains fewer than one valid triangle.")
        verts = np.asarray(nums, dtype=np.float64)
        tri_count = len(verts) // 3
        triangles = verts[: tri_count * 3].reshape(tri_count, 3, 3)
        method = "ascii-stl"
    else:
        if len(data) < 84:
            raise ValueError("Binary STL header is incomplete.")
        tri_count = struct.unpack("<I", data[80:84])[0]
        if tri_count == 0 or 84 + tri_count * 50 > len(data):
            raise ValueError("Binary STL triangle count does not match file size.")
        dt = np.dtype(
            [
                ("normal", "<f4", (3,)),
                ("verts", "<f4", (3, 3)),
                ("attr", "<u2"),
            ]
        )
        arr = np.frombuffer(data, dtype=dt, count=tri_count, offset=84)
        triangles = arr["verts"].astype(np.float64)
        method = "binary-stl"

    if not np.all(np.isfinite(triangles)):
        raise ValueError("STL mesh contains NaN or infinite coordinates.")

    dims = _compute_dims(triangles)
    return ParsedMesh(
        triangles=triangles,
        source_unit=None,
        parse_method=method,
        triangle_count=len(triangles),
        raw_dimensions_mm=dims,
    )


def _parse_obj_bytes(data: bytes) -> ParsedMesh:
    text = data.decode("utf-8", errors="ignore")
    vertices: List[List[float]] = []
    tri_list: List[Tuple[int, int, int]] = []

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("v ") or line.startswith("v\t"):
            parts = line.split()
            if len(parts) >= 4:
                vertices.append([float(parts[1]), float(parts[2]), float(parts[3])])
        elif line.startswith("f ") or line.startswith("f\t"):
            tokens = line.split()[1:]
            idxs: List[int] = []
            v_len = len(vertices)
            for tok in tokens:
                raw_v = tok.split("/")[0]
                if not raw_v:
                    continue
                vi = int(raw_v)
                resolved = vi - 1 if vi > 0 else v_len + vi
                if 0 <= resolved < v_len:
                    idxs.append(resolved)
            for k in range(1, len(idxs) - 1):
                tri_list.append((idxs[0], idxs[k], idxs[k + 1]))

    if not tri_list:
        raise ValueError("OBJ file contains no valid triangular faces.")

    verts_arr = np.asarray(vertices, dtype=np.float64)
    idx_arr = np.asarray(tri_list, dtype=np.int64)
    triangles = verts_arr[idx_arr]
    if not np.all(np.isfinite(triangles)):
        raise ValueError("OBJ mesh contains invalid coordinates.")

    return ParsedMesh(
        triangles=triangles,
        source_unit=None,
        parse_method="obj-mesh",
        triangle_count=len(triangles),
        raw_dimensions_mm=_compute_dims(triangles),
    )


def _parse_transform_attr(raw: Optional[str]) -> np.ndarray:
    """Parses 3MF 12-float affine matrix m00..m32 into 4x4 row-vector transform."""
    mat = np.eye(4, dtype=np.float64)
    if not raw:
        return mat
    vals = [float(x) for x in raw.strip().split()]
    if len(vals) != 12:
        return mat
    # 3MF stores row-major for row vectors: [x y z 1] * M_4x3
    mat[0, :3] = vals[0:3]
    mat[1, :3] = vals[3:6]
    mat[2, :3] = vals[6:9]
    mat[3, :3] = vals[9:12]
    return mat


def _apply_matrix(pts: np.ndarray, mat: np.ndarray) -> np.ndarray:
    return pts @ mat[:3, :3] + mat[3, :3]


def _parse_3mf_bytes(data: bytes) -> ParsedMesh:
    import io

    try:
        zf = zipfile.ZipFile(io.BytesIO(data), "r")
    except zipfile.BadZipFile as exc:
        raise ValueError("3MF archive is corrupted or not a valid ZIP container.") from exc

    model_entries = [n for n in zf.namelist() if n.lower().endswith(".model")]
    if not model_entries:
        raise ValueError("3MF archive does not contain a 3D model XML entry.")

    # Prefer root /3D/3dmodel.model first
    model_entries.sort(key=lambda n: (0 if "3dmodel.model" in n.lower() else 1, len(n)))

    all_tris: List[np.ndarray] = []
    detected_unit = "millimeter"

    # Build global map of objects across model files so multi-part 3MFs resolve cleanly
    objects: Dict[Tuple[str, str], Dict[str, Any]] = {}
    root_builds: List[Tuple[str, List[Tuple[str, Optional[str], np.ndarray]]]] = []

    for entry in model_entries:
        xml_data = zf.read(entry)
        try:
            root = ET.fromstring(xml_data)
        except ET.ParseError as exc:
            raise ValueError(f"3MF XML parse error in {entry}: {exc}") from exc

        if "3dmodel.model" in entry.lower() or detected_unit == "millimeter":
            u = (root.attrib.get("unit") or "millimeter").lower()
            if u in UNIT_TO_MM:
                detected_unit = u

        scale_mm = UNIT_TO_MM.get((root.attrib.get("unit") or "millimeter").lower(), 1.0)

        for obj in root.iter():
            if not obj.tag.endswith("object"):
                continue
            oid = obj.attrib.get("id")
            if not oid:
                continue

            mesh_el = None
            comp_list: List[Tuple[str, Optional[str], np.ndarray]] = []
            for child in obj:
                if child.tag.endswith("mesh"):
                    mesh_el = child
                elif child.tag.endswith("components"):
                    for comp in child:
                        if comp.tag.endswith("component"):
                            cid = comp.attrib.get("objectid")
                            cpath = comp.attrib.get("{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path")
                            ctrans = _parse_transform_attr(comp.attrib.get("transform"))
                            if cid:
                                comp_list.append((cid, cpath, ctrans))

            mesh_tris = None
            if mesh_el is not None:
                verts: List[List[float]] = []
                tris: List[List[int]] = []
                for mc in mesh_el:
                    if mc.tag.endswith("vertices"):
                        for v in mc:
                            if v.tag.endswith("vertex"):
                                verts.append(
                                    [
                                        float(v.attrib["x"]) * scale_mm,
                                        float(v.attrib["y"]) * scale_mm,
                                        float(v.attrib["z"]) * scale_mm,
                                    ]
                                )
                    elif mc.tag.endswith("triangles"):
                        for t in mc:
                            if t.tag.endswith("triangle"):
                                tris.append(
                                    [
                                        int(t.attrib["v1"]),
                                        int(t.attrib["v2"]),
                                        int(t.attrib["v3"]),
                                    ]
                                )
                if verts and tris:
                    va = np.asarray(verts, dtype=np.float64)
                    ta = np.asarray(tris, dtype=np.int64)
                    mesh_tris = va[ta]

            objects[(entry.lstrip("/"), oid)] = {
                "tris": mesh_tris,
                "components": comp_list,
            }

        for build in root.iter():
            if not build.tag.endswith("build"):
                continue
            items: List[Tuple[str, Optional[str], np.ndarray]] = []
            for item in build:
                if item.tag.endswith("item"):
                    oid = item.attrib.get("objectid")
                    if oid:
                        ipath = item.attrib.get("{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path")
                        items.append((oid, ipath, _parse_transform_attr(item.attrib.get("transform"))))
            if items:
                root_builds.append((entry.lstrip("/"), items))

    def collect(entry_name: str, oid: str, tf: np.ndarray, depth: int = 0) -> None:
        if depth > 12:
            return
        node = objects.get((entry_name.lstrip("/"), oid))
        if not node:
            return
        if node["tris"] is not None:
            pts = node["tris"].reshape(-1, 3)
            transformed = _apply_matrix(pts, tf).reshape(-1, 3, 3)
            all_tris.append(transformed)
        for cid, cpath, ctf in node["components"]:
            target_entry = cpath.lstrip("/") if cpath else entry_name
            combined = ctf @ tf
            collect(target_entry, cid, combined, depth + 1)

    for entry_name, items in root_builds:
        for oid, ipath, itf in items:
            target_entry = ipath.lstrip("/") if ipath else entry_name
            collect(target_entry, oid, itf)

    # Fallback if 3MF had meshes without explicit build items
    if not all_tris:
        for obj_data in objects.values():
            if obj_data["tris"] is not None:
                all_tris.append(obj_data["tris"])

    if not all_tris:
        raise ValueError("3MF archive contains no printable mesh triangles.")

    triangles = np.concatenate(all_tris, axis=0)
    return ParsedMesh(
        triangles=triangles,
        source_unit=detected_unit,
        parse_method="3mf-xml",
        triangle_count=len(triangles),
        raw_dimensions_mm=_compute_dims(triangles),
    )


def parse_model_bytes(file_name: str, data: bytes, unit_multiplier: float = 1.0) -> ParsedMesh:
    ext = Path(file_name).suffix.lower().lstrip(".")
    if ext == "stl":
        parsed = _parse_stl_bytes(data)
    elif ext == "obj":
        parsed = _parse_obj_bytes(data)
    elif ext == "3mf":
        parsed = _parse_3mf_bytes(data)
    else:
        raise ValueError(
            f"Unsupported file format '.{ext}'. Only .stl, .obj, and .3mf are supported."
        )

    if unit_multiplier != 1.0:
        scaled_tris = parsed.triangles * float(unit_multiplier)
        return ParsedMesh(
            triangles=scaled_tris,
            source_unit=parsed.source_unit or "user-confirmed",
            parse_method=parsed.parse_method,
            triangle_count=parsed.triangle_count,
            raw_dimensions_mm=_compute_dims(scaled_tris),
        )
    return parsed


def _compute_dims(triangles: np.ndarray) -> Dict[str, float]:
    pts = triangles.reshape(-1, 3)
    mn = pts.min(axis=0)
    mx = pts.max(axis=0)
    span = mx - mn
    return {
        "xMm": round(float(span[0]), 2),
        "yMm": round(float(span[1]), 2),
        "zMm": round(float(span[2]), 2),
    }


def write_binary_stl(triangles: np.ndarray, dest_path: Path) -> None:
    """Writes float32 binary STL without mutating original upload."""
    v0 = triangles[:, 0, :]
    v1 = triangles[:, 1, :]
    v2 = triangles[:, 2, :]
    normals = np.cross(v1 - v0, v2 - v0)
    norms = np.linalg.norm(normals, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    normals = (normals / norms).astype("<f4")

    dt = np.dtype(
        [
            ("normal", "<f4", (3,)),
            ("verts", "<f4", (3, 3)),
            ("attr", "<u2"),
        ]
    )
    records = np.empty(len(triangles), dtype=dt)
    records["normal"] = normals
    records["verts"] = triangles.astype("<f4")
    records["attr"] = 0

    header = b"Vision2Print CrealityPrint Working Mesh".ljust(80, b"\x00")[:80]
    with dest_path.open("wb") as f:
        f.write(header)
        f.write(struct.pack("<I", len(triangles)))
        records.tofile(f)


def compute_volume_and_area(triangles: np.ndarray) -> Tuple[float, float, np.ndarray, np.ndarray, np.ndarray]:
    """Returns (volume_cm3, surface_area_cm2, face_normals, face_areas_mm2, cog_mm)."""
    v0 = triangles[:, 0, :]
    v1 = triangles[:, 1, :]
    v2 = triangles[:, 2, :]
    cross_v = np.cross(v1 - v0, v2 - v0)
    double_areas = np.linalg.norm(cross_v, axis=1)
    areas_mm2 = 0.5 * double_areas

    safe_norm = np.where(double_areas[:, None] > 1e-12, double_areas[:, None], 1.0)
    normals = cross_v / safe_norm

    signed_tet_vols = np.einsum("ij,ij->i", v0, np.cross(v1, v2)) / 6.0
    total_signed_vol_mm3 = float(np.sum(signed_tet_vols))
    vol_sign = -1.0 if total_signed_vol_mm3 < 0 else 1.0
    vol_mm3 = abs(total_signed_vol_mm3)

    if vol_mm3 > 1e-9:
        tet_centroids = (v0 + v1 + v2) / 4.0
        weighted = (signed_tet_vols[:, None] * vol_sign) * tet_centroids
        cog = np.sum(weighted, axis=0) / vol_mm3
    else:
        cog = triangles.reshape(-1, 3).mean(axis=0)

    # If mesh normals pointed inward globally, flip normal vectors for analysis
    if total_signed_vol_mm3 < 0:
        normals = -normals

    return round(vol_mm3 / 1000.0, 3), round(float(np.sum(areas_mm2)) / 100.0, 3), normals, areas_mm2, cog


def detect_topology_and_components(triangles: np.ndarray) -> Dict[str, Any]:
    """Detects non-manifold edges, boundary gaps, degenerate tris, and disconnected shells."""
    # Quantize vertex coordinates at 0.001 mm so STL vertex soup connects cleanly
    q_pts = np.round(triangles * 1000.0).astype(np.int64)
    flat_q = q_pts.reshape(-1, 3)
    _, inverse = np.unique(flat_q, axis=0, return_inverse=True)
    tri_vidx = inverse.reshape(-1, 3)

    v0 = triangles[:, 0, :]
    v1 = triangles[:, 1, :]
    v2 = triangles[:, 2, :]
    areas = 0.5 * np.linalg.norm(np.cross(v1 - v0, v2 - v0), axis=1)
    degenerate_count = int(np.sum(areas < 1e-7))

    same_vert_tris = int(
        np.sum(
            (tri_vidx[:, 0] == tri_vidx[:, 1])
            | (tri_vidx[:, 1] == tri_vidx[:, 2])
            | (tri_vidx[:, 0] == tri_vidx[:, 2])
        )
    )

    # Canonical undirected edge encoding via pair of sorted vertex indices
    e0 = np.sort(tri_vidx[:, [0, 1]], axis=1)
    e1 = np.sort(tri_vidx[:, [1, 2]], axis=1)
    e2 = np.sort(tri_vidx[:, [2, 0]], axis=1)
    all_edges = np.vstack([e0, e1, e2])

    valid_edges = all_edges[all_edges[:, 0] != all_edges[:, 1]]
    if len(valid_edges) == 0:
        return {
            "uniqueVertices": 0,
            "uniqueEdges": 0,
            "boundaryEdges": 0,
            "nonManifoldEdges": 0,
            "degenerateTriangles": degenerate_count + same_vert_tris,
            "watertight": False,
            "isManifold": False,
            "componentCount": 0,
            "componentVertexMap": inverse,
        }

    num_verts = int(inverse.max()) + 1
    edge_keys = valid_edges[:, 0] * num_verts + valid_edges[:, 1]
    _, edge_counts = np.unique(edge_keys, return_counts=True)

    boundary_edges = int(np.sum(edge_counts == 1))
    non_manifold_edges = int(np.sum(edge_counts > 2))

    # Disjoint set for disconnected shells
    parent = np.arange(num_verts, dtype=np.int64)

    def find_root(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = int(parent[x])
        return x

    # Deduplicate edges before Union-Find for O(E) speed
    uniq_idx = np.unique(edge_keys, return_index=True)[1]
    for a, b in valid_edges[uniq_idx]:
        ra = find_root(int(a))
        rb = find_root(int(b))
        if ra != rb:
            parent[rb] = ra

    roots = np.empty(len(tri_vidx), dtype=np.int64)
    for i in range(len(tri_vidx)):
        roots[i] = find_root(int(tri_vidx[i, 0]))
    uniq_comp_roots, tri_comp_ids = np.unique(roots, return_inverse=True)

    return {
        "uniqueVertices": num_verts,
        "uniqueEdges": int(len(edge_counts)),
        "boundaryEdges": boundary_edges,
        "nonManifoldEdges": non_manifold_edges,
        "degenerateTriangles": degenerate_count + same_vert_tris,
        "watertight": boundary_edges == 0 and non_manifold_edges == 0,
        "isManifold": non_manifold_edges == 0,
        "componentCount": int(len(uniq_comp_roots)),
        "triComponentIds": tri_comp_ids,
    }


def estimate_wall_thickness(
    triangles: np.ndarray, normals: np.ndarray, areas_mm2: np.ndarray, sample_limit: int = 360
) -> Dict[str, Any]:
    """Vectorized inward-normal Möller–Trumbore ray thickness measurement."""
    valid_mask = areas_mm2 > 1e-6
    valid_tris = triangles[valid_mask]
    valid_norms = normals[valid_mask]
    valid_areas = areas_mm2[valid_mask]

    if len(valid_tris) == 0:
        return {
            "minWallThicknessMm": None,
            "p10WallThicknessMm": None,
            "medianWallThicknessMm": None,
            "thinWallRatio": 0.0,
            "subNozzleRatio": 0.0,
        }

    # Area-weighted deterministic sample across faces
    rng = np.random.default_rng(42)
    probs = valid_areas / np.sum(valid_areas)
    n_samples = min(sample_limit, len(valid_tris))
    sample_idx = rng.choice(len(valid_tris), size=n_samples, replace=False, p=probs)

    centroids = valid_tris[sample_idx].mean(axis=1)
    rays_d = -valid_norms[sample_idx]
    rays_o = centroids + rays_d * 0.01  # nudge 0.01 mm inside surface

    # Triangle AABBs to cull far triangles cleanly before ray intersection
    v0 = valid_tris[:, 0, :]
    v1 = valid_tris[:, 1, :]
    v2 = valid_tris[:, 2, :]
    e1 = v1 - v0
    e2 = v2 - v0

    tri_min = np.minimum(np.minimum(v0, v1), v2)
    tri_max = np.maximum(np.maximum(v0, v1), v2)

    thicknesses: List[float] = []
    eps = 1e-7

    # Process rays in chunks to bound peak RAM on high-poly meshes (< 25 MB)
    for idx in range(n_samples):
        o = rays_o[idx]
        d = rays_d[idx]

        # Fast ray-AABB slab filter across all triangles
        with np.errstate(divide="ignore", invalid="ignore"):
            inv_d = np.where(np.abs(d) > 1e-9, 1.0 / d, 1e12)
        t0 = (tri_min - o) * inv_d
        t1 = (tri_max - o) * inv_d
        tmin = np.max(np.minimum(t0, t1), axis=1)
        tmax = np.min(np.maximum(t0, t1), axis=1)
        cand = np.where((tmax >= np.maximum(tmin, 0.0)) & (tmin < 120.0))[0]
        if len(cand) == 0:
            continue

        ce1 = e1[cand]
        ce2 = e2[cand]
        cv0 = v0[cand]

        h = np.cross(d, ce2)
        a = np.einsum("ij,ij->i", ce1, h)
        mask = np.abs(a) > eps
        if not np.any(mask):
            continue

        f = np.zeros_like(a)
        f[mask] = 1.0 / a[mask]
        s = o - cv0
        u = f * np.einsum("ij,ij->i", s, h)
        mask &= (u >= 0.0) & (u <= 1.0)
        if not np.any(mask):
            continue

        q = np.cross(s, ce1)
        v = f * np.einsum("j,ij->i", d, q)
        mask &= (v >= 0.0) & ((u + v) <= 1.0)
        if not np.any(mask):
            continue

        t = f * np.einsum("ij,ij->i", ce2, q)
        mask &= (t > 0.02) & (t < 120.0)
        if not np.any(mask):
            continue

        # Only accept hits striking an opposite-facing wall (dot(d, hit_normal) > 0.2)
        hit_n = valid_norms[cand[mask]]
        opp_mask = np.einsum("j,ij->i", d, hit_n) > 0.2
        valid_t = t[mask][opp_mask]
        if len(valid_t) > 0:
            thicknesses.append(float(np.min(valid_t)))

    if not thicknesses:
        return {
            "minWallThicknessMm": None,
            "p10WallThicknessMm": None,
            "medianWallThicknessMm": None,
            "thinWallRatio": 0.0,
            "subNozzleRatio": 0.0,
        }

    arr = np.asarray(thicknesses, dtype=np.float64)
    return {
        "minWallThicknessMm": round(float(np.percentile(arr, 2)), 2),
        "p10WallThicknessMm": round(float(np.percentile(arr, 10)), 2),
        "medianWallThicknessMm": round(float(np.median(arr)), 2),
        "thinWallRatio": round(float(np.mean(arr < 0.8)), 3),
        "subNozzleRatio": round(float(np.mean(arr < 0.4)), 3),
    }


def detect_unit_ambiguity(
    ext: str,
    raw_dims: Dict[str, float],
    source_unit: Optional[str],
    unit_confirmed: bool,
) -> Dict[str, Any]:
    """Detects likely non-mm CAD scale in STL/OBJ without silently modifying geometry."""
    if ext == "3mf" and source_unit:
        return {
            "ambiguous": False,
            "reason": "",
            "suggestedUnits": [],
            "detectedUnit": source_unit,
        }
    if unit_confirmed:
        return {
            "ambiguous": False,
            "reason": "",
            "suggestedUnits": [],
            "detectedUnit": "millimeter",
        }

    max_dim = max(raw_dims["xMm"], raw_dims["yMm"], raw_dims["zMm"])
    min_dim = min(raw_dims["xMm"], raw_dims["yMm"], raw_dims["zMm"])

    if max_dim < 4.0:
        return {
            "ambiguous": True,
            "reason": (
                f"Model maximum dimension is only {max_dim:.2f} mm. STL/OBJ files have no explicit unit metadata; "
                "this model may have been exported in meters, centimeters, or inches."
            ),
            "suggestedUnits": [
                {"unit": "inch", "label": f"Inches (×25.4 → {round(max_dim*25.4,1)} mm max)", "multiplier": 25.4},
                {"unit": "centimeter", "label": f"Centimeters (×10 → {round(max_dim*10,1)} mm max)", "multiplier": 10.0},
                {"unit": "meter", "label": f"Meters (×1000 → {round(max_dim*1000,1)} mm max)", "multiplier": 1000.0},
                {"unit": "millimeter", "label": f"Keep Millimeters ({max_dim:.2f} mm)", "multiplier": 1.0},
            ],
            "detectedUnit": "unknown",
        }

    if max_dim > 500.0:
        return {
            "ambiguous": True,
            "reason": (
                f"Model spans {max_dim:.1f} mm, which exceeds printable bed dimensions. "
                "Please confirm whether the file was exported in millimeters, micrometers (÷1000), or scaled CAD units."
            ),
            "suggestedUnits": [
                {"unit": "millimeter", "label": f"Millimeters ({max_dim:.1f} mm — exceeds bed)", "multiplier": 1.0},
                {"unit": "micron", "label": f"Micrometers (÷1000 → {round(max_dim/1000,2)} mm max)", "multiplier": 0.001},
            ],
            "detectedUnit": "unknown",
        }

    if min_dim > 0 and max_dim < 12.0:
        return {
            "ambiguous": True,
            "reason": (
                f"Model max dimension is {max_dim:.2f} mm. Confirm whether your STL/OBJ export used millimeters or inches."
            ),
            "suggestedUnits": [
                {"unit": "millimeter", "label": f"Millimeters ({max_dim:.2f} mm)", "multiplier": 1.0},
                {"unit": "inch", "label": f"Inches (×25.4 → {round(max_dim*25.4,1)} mm max)", "multiplier": 25.4},
            ],
            "detectedUnit": "unknown",
        }

    return {
        "ambiguous": False,
        "reason": "",
        "suggestedUnits": [],
        "detectedUnit": "millimeter",
    }


def analyze_geometry(
    file_name: str,
    data: bytes,
    unit_multiplier: float = 1.0,
    unit_confirmed: bool = False,
) -> Tuple[ParsedMesh, Dict[str, Any]]:
    ext = Path(file_name).suffix.lower().lstrip(".")
    parsed = parse_model_bytes(file_name, data, unit_multiplier=unit_multiplier)
    vol_cm3, area_cm2, normals, areas_mm2, cog = compute_volume_and_area(parsed.triangles)
    topo = detect_topology_and_components(parsed.triangles)
    thickness = estimate_wall_thickness(parsed.triangles, normals, areas_mm2)
    unit_info = detect_unit_ambiguity(
        ext=ext,
        raw_dims=parsed.raw_dimensions_mm,
        source_unit=parsed.source_unit,
        unit_confirmed=unit_confirmed,
    )

    if topo["degenerateTriangles"] == parsed.triangle_count:
        raise ValueError("Uploaded mesh contains only degenerate zero-area triangles.")

    report = {
        "fileName": Path(file_name).name,
        "fileFormat": ext,
        "fileSizeBytes": len(data),
        "parseMethod": parsed.parse_method,
        "unitMultiplier": unit_multiplier,
        "unitAmbiguity": unit_info,
        "triangleCount": parsed.triangle_count,
        "originalDimensions": parsed.raw_dimensions_mm,
        "volumeCm3": vol_cm3,
        "surfaceAreaCm2": area_cm2,
        "centerOfGravityMm": {
            "x": round(float(cog[0]), 2),
            "y": round(float(cog[1]), 2),
            "z": round(float(cog[2]), 2),
        },
        "topology": {
            "uniqueVertices": topo["uniqueVertices"],
            "uniqueEdges": topo["uniqueEdges"],
            "boundaryEdges": topo["boundaryEdges"],
            "nonManifoldEdges": topo["nonManifoldEdges"],
            "degenerateTriangles": topo["degenerateTriangles"],
            "watertight": topo["watertight"],
            "isManifold": topo["isManifold"],
            "componentCount": topo["componentCount"],
        },
        "wallThickness": thickness,
        "triComponentIds": topo.get("triComponentIds"),
        "faceNormals": normals,
        "faceAreasMm2": areas_mm2,
    }
    return parsed, report


def build_preview_positions(triangles: np.ndarray, max_inline_tris: int = 15000) -> Optional[List[float]]:
    """Returns full flattened CAD coordinates inline when compact, else None (served via lossless binary endpoint)."""
    n = len(triangles)
    if n == 0 or n > max_inline_tris:
        return None
    return np.round(triangles.reshape(-1), 3).astype(float).tolist()


def build_preview_mesh_bytes(triangles: np.ndarray) -> bytes:
    """Returns lossless little-endian float32 CAD vertex triplet buffer for WebGL preview."""
    if len(triangles) == 0:
        return b""
    return np.ascontiguousarray(triangles.reshape(-1), dtype="<f4").tobytes()
