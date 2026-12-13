"""Intelligent orientation evaluation, stability/overhang scoring, and printability gate."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from server.config.settings import PRINTER_SPEC


def _rotation_matrix_from_two_vectors(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """Rodrigues rotation matrix mapping unit vector src -> unit vector dst."""
    a = src / (np.linalg.norm(src) + 1e-12)
    b = dst / (np.linalg.norm(dst) + 1e-12)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if c > 0.999999:
        return np.eye(3, dtype=np.float64)
    if c < -0.999999:
        # 180 degree flip around X (or Y if parallel to X)
        ortho = np.array([1.0, 0.0, 0.0]) if abs(a[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
        axis = np.cross(a, ortho)
        axis /= np.linalg.norm(axis) + 1e-12
        # Rodrigues for pi: R = 2 a*a^T - I
        return 2.0 * np.outer(axis, axis) - np.eye(3, dtype=np.float64)
    s = float(np.linalg.norm(v))
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]], dtype=np.float64)
    return np.eye(3, dtype=np.float64) + k + (k @ k) * ((1.0 - c) / (s * s))


def _rotate_and_ground(
    triangles: np.ndarray,
    normals: np.ndarray,
    rot_mat: np.ndarray,
    cog: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, Dict[str, float]]:
    pts = triangles.reshape(-1, 3) @ rot_mat.T
    min_pt = pts.min(axis=0)
    max_pt = pts.max(axis=0)
    span = max_pt - min_pt

    # If Y > 220 and X <= 220 (and rotated 90 deg around Z swaps X/Y to fit cleanly), align long XY along Y or X
    z90 = np.eye(3, dtype=np.float64)
    max_x, max_y = PRINTER_SPEC["buildVolumeMm"]["x"], PRINTER_SPEC["buildVolumeMm"]["y"]
    if span[0] > max_x and span[1] <= max_x and span[0] <= max_y:
        z90 = np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]], dtype=np.float64)
        rot_mat = z90 @ rot_mat
        pts = triangles.reshape(-1, 3) @ rot_mat.T
        min_pt = pts.min(axis=0)
        max_pt = pts.max(axis=0)
        span = max_pt - min_pt

    # Place minZ = 0 and center XY around Ender-3 V3 SE build plate center (110, 110)
    center_xy = 0.5 * (min_pt[:2] + max_pt[:2])
    offset = np.array([110.0 - center_xy[0], 110.0 - center_xy[1], -min_pt[2]], dtype=np.float64)
    placed_pts = pts + offset
    placed_tris = placed_pts.reshape(-1, 3, 3)
    placed_norms = normals @ rot_mat.T
    placed_cog = cog @ rot_mat.T + offset

    dims = {
        "xMm": round(float(span[0]), 2),
        "yMm": round(float(span[1]), 2),
        "zMm": round(float(span[2]), 2),
    }
    return placed_tris, placed_norms, placed_cog, dims, rot_mat


def _convex_hull_2d(points: np.ndarray) -> np.ndarray:
    """Andrew's monotone chain 2D convex hull."""
    if len(points) < 3:
        return points
    pts = np.unique(np.round(points, 3), axis=0)
    if len(pts) < 3:
        return pts
    pts = pts[np.lexsort((pts[:, 1], pts[:, 0]))]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return np.asarray(lower[:-1] + upper[:-1], dtype=np.float64)


def _polygon_area_and_margin(hull: np.ndarray, px: float, py: float) -> Tuple[float, float]:
    """Returns (polygonAreaMm2, signedMinDistanceFromPointToHullEdgesMm)."""
    if len(hull) < 3:
        return 0.0, -5.0
    x = hull[:, 0]
    y = hull[:, 1]
    area = 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))

    # Signed edge distance for CCW convex hull (positive = inside hull)
    signed_dists = []
    p = np.array([px, py], dtype=np.float64)
    n = len(hull)
    for i in range(n):
        a = hull[i]
        b = hull[(i + 1) % n]
        edge = b - a
        elen = float(np.linalg.norm(edge))
        if elen < 1e-8:
            continue
        # Left inward normal for CCW polygon
        inward = np.array([-edge[1] / elen, edge[0] / elen])
        signed_dists.append(float(np.dot(p - a, inward)))
    margin = min(signed_dists) if signed_dists else -5.0
    return area, margin


def _euler_description(rot_mat: np.ndarray) -> Tuple[float, float, float]:
    """Extracts intrinsic XYZ degrees cleanly for UI display & reproducibility."""
    sy = math.sqrt(rot_mat[0, 0] ** 2 + rot_mat[1, 0] ** 2)
    singular = sy < 1e-6
    if not singular:
        rx = math.atan2(rot_mat[2, 1], rot_mat[2, 2])
        ry = math.atan2(-rot_mat[2, 0], sy)
        rz = math.atan2(rot_mat[1, 0], rot_mat[0, 0])
    else:
        rx = math.atan2(-rot_mat[1, 2], rot_mat[1, 1])
        ry = math.atan2(-rot_mat[2, 0], sy)
        rz = 0.0
    return (
        round(math.degrees(rx), 1),
        round(math.degrees(ry), 1),
        round(math.degrees(rz), 1),
    )


def _generate_candidate_rotations(
    normals: np.ndarray,
    areas_mm2: np.ndarray,
) -> List[Tuple[str, np.ndarray, str]]:
    """Builds deduplicated orientation candidates: Original + 6 principal + large planar faces."""
    down = np.array([0.0, 0.0, -1.0], dtype=np.float64)
    raw_candidates: List[Tuple[str, np.ndarray, str]] = [
        ("original", np.eye(3, dtype=np.float64), "As uploaded"),
        ("+X Down", _rotation_matrix_from_two_vectors(np.array([1.0, 0.0, 0.0]), down), "+X face on bed"),
        ("-X Down", _rotation_matrix_from_two_vectors(np.array([-1.0, 0.0, 0.0]), down), "-X face on bed"),
        ("+Y Down", _rotation_matrix_from_two_vectors(np.array([0.0, 1.0, 0.0]), down), "+Y face on bed"),
        ("-Y Down", _rotation_matrix_from_two_vectors(np.array([0.0, -1.0, 0.0]), down), "-Y face on bed"),
        ("+Z Down (Flip 180)", _rotation_matrix_from_two_vectors(np.array([0.0, 0.0, 1.0]), down), "Inverted Z (+Z on bed)"),
    ]

    # Cluster dominant planar normals from mesh faces to capture angled bracket/housing bases
    rounded_norms = np.round(normals, 2)
    area_by_dir: Dict[Tuple[float, float, float], Tuple[float, np.ndarray]] = {}
    for i in range(len(rounded_norms)):
        key = (float(rounded_norms[i, 0]), float(rounded_norms[i, 1]), float(rounded_norms[i, 2]))
        if key not in area_by_dir:
            area_by_dir[key] = [float(areas_mm2[i]), normals[i] * areas_mm2[i]]
        else:
            area_by_dir[key][0] += float(areas_mm2[i])
            area_by_dir[key][1] += normals[i] * areas_mm2[i]

    top_dirs = sorted(area_by_dir.values(), key=lambda x: x[0], reverse=True)[:5]
    for idx, (tot_area, wnorm) in enumerate(top_dirs):
        nrm = wnorm / (np.linalg.norm(wnorm) + 1e-12)
        rot = _rotation_matrix_from_two_vectors(nrm, down)
        raw_candidates.append((f"Planar Face #{idx+1}", rot, f"Largest planar face ({tot_area/100:.1f} cm²)"))

    # Deduplicate matrices whose rotated down-axis matches within ~3 degrees (excluding original)
    unique: List[Tuple[str, np.ndarray, str]] = []
    seen_rotations: List[np.ndarray] = []
    for label, rot, desc in raw_candidates:
        is_dup = False
        if label != "original":
            for prev in seen_rotations:
                # Compare Frobenius distance of rotation matrices (accounting for Z in-plane similarity)
                if np.linalg.norm(rot[2] - prev[2]) < 0.05:
                    is_dup = True
                    break
        if not is_dup:
            seen_rotations.append(rot)
            unique.append((label, rot, desc))

    return unique


def evaluate_orientation_candidate(
    candidate_id: str,
    label: str,
    description: str,
    triangles: np.ndarray,
    normals: np.ndarray,
    areas_mm2: np.ndarray,
    cog: np.ndarray,
    tri_component_ids: Optional[np.ndarray],
    rot_mat: np.ndarray,
    scale_factor: float = 1.0,
    intended_application: str = "functional",
    load_axis: str = "auto",
    critical_surface: str = "auto",
    material_id: str = "PLA",
    wall_thickness: Optional[Dict[str, Any]] = None,
    topology: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Computes full physical metrics, stability, overhang, and multi-objective suitability scores."""
    scaled_tris = triangles * scale_factor
    scaled_areas = areas_mm2 * (scale_factor ** 2)
    scaled_cog = cog * scale_factor

    placed_tris, placed_norms, placed_cog, dims, final_rot = _rotate_and_ground(
        scaled_tris, normals, rot_mat, scaled_cog
    )

    bv = PRINTER_SPEC["buildVolumeMm"]
    fits_bv = dims["xMm"] <= bv["x"] and dims["yMm"] <= bv["y"] and dims["zMm"] <= bv["z"]

    pts = placed_tris.reshape(-1, 3)
    # Bed contact zone: triangles near Z=0 with downward normal
    tri_min_z = placed_tris[:, :, 2].min(axis=1)
    tri_max_z = placed_tris[:, :, 2].max(axis=1)
    contact_mask = (tri_min_z <= 0.35) & (tri_max_z <= 0.85) & (placed_norms[:, 2] < -0.90)
    contact_area_mm2 = float(np.sum(scaled_areas[contact_mask]))

    if np.any(contact_mask):
        contact_pts = placed_tris[contact_mask].reshape(-1, 3)
        base_pts = contact_pts[contact_pts[:, 2] <= 0.45][:, :2]
    else:
        near_bed = pts[pts[:, 2] <= max(0.6, dims["zMm"] * 0.02)][:, :2]
        base_pts = near_bed

    hull = _convex_hull_2d(base_pts) if len(base_pts) >= 3 else np.empty((0, 2))
    hull_area_mm2, cog_margin_mm = _polygon_area_and_margin(hull, float(placed_cog[0]), float(placed_cog[1]))

    base_span_x = float(base_pts[:, 0].max() - base_pts[:, 0].min()) if len(base_pts) else 0.0
    base_span_y = float(base_pts[:, 1].max() - base_pts[:, 1].min()) if len(base_pts) else 0.0
    min_base_span = max(0.5, min(base_span_x, base_span_y))
    slenderness = dims["zMm"] / min_base_span

    # Floating shell check (disconnected components suspended above bed)
    floating_components = 0
    if tri_component_ids is not None:
        comp_ids = np.unique(tri_component_ids)
        for cid in comp_ids:
            cmask = tri_component_ids == cid
            comp_min_z = float(placed_tris[cmask, :, 2].min())
            if comp_min_z > 0.35:
                floating_components += 1

    # Overhang detection (> 45 degrees from vertical => normal.z < -cos(45deg) = -0.707)
    above_bed = tri_min_z > 0.35
    overhang_45_mask = above_bed & (placed_norms[:, 2] < -0.707)
    severe_overhang_mask = above_bed & (placed_norms[:, 2] < -0.866)  # > 60 deg from vertical (shallow/flat ceiling!)
    overhang_area_mm2 = float(np.sum(scaled_areas[overhang_45_mask]))
    severe_overhang_area_mm2 = float(np.sum(scaled_areas[severe_overhang_mask]))

    total_area_mm2 = max(1.0, float(np.sum(scaled_areas)))
    overhang_ratio = overhang_area_mm2 / total_area_mm2
    needs_supports = severe_overhang_area_mm2 > 25.0 or overhang_area_mm2 > 120.0 or floating_components > 0

    # Warping risk: sharp-cornered long XY footprints (>= 110 mm) especially with PETG or thin low-contact
    max_xy = max(dims["xMm"], dims["yMm"])
    warping_risk = "high" if (max_xy >= 140 and material_id == "PETG") or (max_xy >= 165) else (
        "moderate" if max_xy >= 100 else "low"
    )

    # Adhesion / stability check
    is_unstable = (
        cog_margin_mm < 0.0
        or contact_area_mm2 < 25.0
        or slenderness > 4.5
        or (dims["zMm"] > 80.0 and contact_area_mm2 < 180.0)
    )
    needs_brim = is_unstable or warping_risk in ("moderate", "high") or (contact_area_mm2 < 120.0)

    # Compute structural XY alignment score based on load vector
    # Map original load axis vector into placed orientation
    axis_vectors = {
        "x": np.array([1.0, 0.0, 0.0]),
        "y": np.array([0.0, 1.0, 0.0]),
        "z": np.array([0.0, 0.0, 1.0]),
    }
    if load_axis in axis_vectors:
        placed_load_vec = final_rot @ axis_vectors[load_axis]
        # Ideal load vector lies completely in XY plane (|z| == 0) so extruded loops carry tensile load!
        xy_alignment = 1.0 - abs(float(placed_load_vec[2]))
    else:
        # Automatic load axis heuristic: longest bending dimension aligned along XY rather than tall Z
        max_dim = max(dims["xMm"], dims["yMm"], dims["zMm"], 1.0)
        xy_alignment = max(dims["xMm"], dims["yMm"]) / max_dim
        if dims["zMm"] == max_dim:
            xy_alignment *= 0.65

    # Critical surface score: top surfaces (+Z) and support-free surfaces get highest finish score
    surface_vectors = {
        "top": np.array([0.0, 0.0, 1.0]),
        "front": np.array([0.0, -1.0, 0.0]),
        "side": np.array([1.0, 0.0, 0.0]),
    }
    critical_scar_penalty = 0.0
    if critical_surface in surface_vectors:
        placed_crit = final_rot @ surface_vectors[critical_surface]
        # Penalize if critical surface faces downward onto supports (placed_crit.z < -0.5)
        if placed_crit[2] < -0.3:
            critical_scar_penalty += 35.0
        elif placed_crit[2] > 0.7:
            critical_scar_penalty -= 12.0  # Bonus for smooth upward face

    # Upward flat finish ratio (+Z planes get crisp top layer) vs curved stair-stepping
    top_area_mm2 = float(np.sum(scaled_areas[placed_norms[:, 2] > 0.90]))
    stair_step_area_mm2 = float(np.sum(scaled_areas[(np.abs(placed_norms[:, 2]) > 0.12) & (np.abs(placed_norms[:, 2]) < 0.75)]))

    # Composite sub-scores (0..100 normalized intuition)
    reliability_score = 100.0
    if not fits_bv:
        reliability_score -= 1000.0
    if cog_margin_mm < 0:
        reliability_score -= 45.0
    elif cog_margin_mm < 2.0:
        reliability_score -= 15.0
    if contact_area_mm2 < 50.0:
        reliability_score -= 28.0
    elif contact_area_mm2 > 400.0:
        reliability_score += 8.0
    reliability_score -= min(35.0, slenderness * 4.5)
    reliability_score -= min(38.0, (overhang_area_mm2 / total_area_mm2) * 85.0)
    reliability_score -= floating_components * 20.0
    if warping_risk == "high":
        reliability_score -= 10.0

    strength_score = (
        0.55 * (xy_alignment * 100.0)
        + 0.30 * reliability_score
        + 0.15 * min(100.0, (contact_area_mm2 / max(1.0, total_area_mm2 * 0.25)) * 100.0)
    )
    if intended_application == "load_bearing" and load_axis == "unknown":
        strength_score -= 10.0

    surface_score = (
        100.0
        - min(45.0, (overhang_area_mm2 / total_area_mm2) * 95.0)
        - min(25.0, (stair_step_area_mm2 / total_area_mm2) * 40.0)
        + min(15.0, (top_area_mm2 / total_area_mm2) * 25.0)
        - critical_scar_penalty
        + (0.20 * reliability_score if fits_bv else -500.0)
    )

    if intended_application == "load_bearing":
        recommended_score = 0.55 * reliability_score + 0.35 * strength_score + 0.10 * surface_score
    elif intended_application == "decorative":
        recommended_score = 0.45 * reliability_score + 0.45 * surface_score + 0.10 * strength_score
    else:
        recommended_score = 0.50 * reliability_score + 0.30 * strength_score + 0.20 * surface_score

    rx, ry, rz = _euler_description(final_rot)

    reasons = []
    if contact_area_mm2 >= 100.0:
        reasons.append(f"broad bed contact ({contact_area_mm2/100:.1f} cm²)")
    else:
        reasons.append(f"small bed contact ({contact_area_mm2/100:.1f} cm² — brim advised)")
    if overhang_area_mm2 <= 40.0:
        reasons.append("minimal overhangs")
    else:
        reasons.append(f"{overhang_area_mm2/100:.1f} cm² overhanging faces")
    if xy_alignment >= 0.8:
        reasons.append("favorable XY layer orientation")
    if slenderness <= 3.0 and cog_margin_mm >= 0:
        reasons.append("stable center of gravity")

    return {
        "id": candidate_id,
        "label": label,
        "description": description,
        "rotationMatrix": [[round(float(v), 6) for v in row] for row in final_rot],
        "eulerDeg": {"x": rx, "y": ry, "z": rz},
        "dimensions": dims,
        "fitsBuildVolume": bool(fits_bv),
        "contactAreaCm2": round(contact_area_mm2 / 100.0, 2),
        "hullAreaCm2": round(hull_area_mm2 / 100.0, 2),
        "cogMarginMm": round(cog_margin_mm, 2),
        "slendernessRatio": round(slenderness, 2),
        "overhangAreaCm2": round(overhang_area_mm2 / 100.0, 2),
        "overhangFraction": round(overhang_ratio, 3),
        "needsSupports": bool(needs_supports),
        "needsBrim": bool(needs_brim),
        "isUnstable": bool(is_unstable),
        "floatingComponents": int(floating_components),
        "warpingRisk": warping_risk,
        "xyStrengthAlignment": round(xy_alignment, 3),
        "placedCogMm": {
            "x": round(float(placed_cog[0]), 2),
            "y": round(float(placed_cog[1]), 2),
            "z": round(float(placed_cog[2]), 2),
        },
        "scores": {
            "reliability": round(reliability_score, 2),
            "recommended": round(recommended_score, 2),
            "maxStrength": round(strength_score, 2),
            "bestSurface": round(surface_score, 2),
        },
        "reasonSummary": ", ".join(reasons).capitalize() + ".",
        "_placedTris": placed_tris,
    }


def analyze_orientations(
    triangles: np.ndarray,
    geometry_report: Dict[str, Any],
    scale_factor: float = 1.0,
    intended_application: str = "functional",
    load_axis: str = "auto",
    critical_surface: str = "auto",
    material_id: str = "PLA",
) -> Dict[str, Any]:
    normals = geometry_report["faceNormals"]
    areas_mm2 = geometry_report["faceAreasMm2"]
    cog = np.array(
        [
            geometry_report["centerOfGravityMm"]["x"],
            geometry_report["centerOfGravityMm"]["y"],
            geometry_report["centerOfGravityMm"]["z"],
        ],
        dtype=np.float64,
    )
    tri_comp = geometry_report.get("triComponentIds")

    raw_cands = _generate_candidate_rotations(normals, areas_mm2)
    evaluated: List[Dict[str, Any]] = []
    for idx, (label, rot, desc) in enumerate(raw_cands):
        cid = "original" if label == "original" else f"cand_{idx}"
        evaluated.append(
            evaluate_orientation_candidate(
                candidate_id=cid,
                label=label,
                description=desc,
                triangles=triangles,
                normals=normals,
                areas_mm2=areas_mm2,
                cog=cog,
                tri_component_ids=tri_comp,
                rot_mat=rot,
                scale_factor=scale_factor,
                intended_application=intended_application,
                load_axis=load_axis,
                critical_surface=critical_surface,
                material_id=material_id,
                wall_thickness=geometry_report["wallThickness"],
                topology=geometry_report["topology"],
            )
        )

    printable = [c for c in evaluated if c["fitsBuildVolume"]]
    pool = printable if printable else evaluated

    best_rec = max(pool, key=lambda c: c["scores"]["recommended"])
    best_str = max(pool, key=lambda c: c["scores"]["maxStrength"])
    best_surf = max(pool, key=lambda c: c["scores"]["bestSurface"])
    orig = next((c for c in evaluated if c["id"] == "original"), evaluated[0])

    return {
        "anyFitsBuildVolume": len(printable) > 0,
        "candidates": evaluated,
        "presets": {
            "recommended": best_rec,
            "max_strength": best_str,
            "best_surface": best_surf,
            "original": orig,
        },
    }


def build_safety_and_recommendations(
    geometry_report: Dict[str, Any],
    orientation: Dict[str, Any],
    material_id: str,
    quality_id: str,
    infill_percent: int,
    wall_loops: int,
    intended_application: str,
    load_axis: str,
    critical_surface: str,
    enable_supports: bool,
    brim_mode: str,
    layer_height: float,
) -> Dict[str, Any]:
    """Generates printability issues, critical blockers, and recommended printer adjustments."""
    warnings: List[Dict[str, str]] = []
    fatal_blockers: List[Dict[str, str]] = []
    requires_manual_review = False

    topo = geometry_report["topology"]
    thick = geometry_report["wallThickness"]
    dims = orientation["dimensions"]
    bv = PRINTER_SPEC["buildVolumeMm"]

    if not orientation["fitsBuildVolume"]:
        fatal_blockers.append(
            {
                "code": "exceeds_build_volume",
                "title": "Exceeds printable build volume",
                "detail": (
                    f"Oriented size ({dims['xMm']} × {dims['yMm']} × {dims['zMm']} mm) exceeds "
                    "available print bed dimensions."
                ),
            }
        )

    if topo["nonManifoldEdges"] > 0:
        warnings.append(
            {
                "code": "non_manifold",
                "severity": "warning",
                "title": "Non-manifold geometry detected",
                "detail": f"Found {topo['nonManifoldEdges']} non-manifold edges. Verify toolpaths before production.",
            }
        )
        requires_manual_review = True

    if topo["boundaryEdges"] > 0 and not topo["watertight"]:
        warnings.append(
            {
                "code": "open_mesh",
                "severity": "warning",
                "title": "Open or damaged mesh shell",
                "detail": f"Mesh has {topo['boundaryEdges']} unclosed boundary edges (not watertight).",
            }
        )

    if thick["minWallThicknessMm"] is not None:
        if thick["minWallThicknessMm"] < PRINTER_SPEC["minFeatureMm"]:
            warnings.append(
                {
                    "code": "sub_nozzle_wall",
                    "severity": "high",
                    "title": "Fragile thin walls below printable limit",
                    "detail": (
                        f"Minimum detected wall thickness is {thick['minWallThicknessMm']} mm; "
                        "ultra-thin features may fail to slice or break cleanly."
                    ),
                }
            )
            requires_manual_review = True
        elif thick["minWallThicknessMm"] < PRINTER_SPEC["minPrintableWallMm"]:
            warnings.append(
                {
                    "code": "thin_wall",
                    "severity": "warning",
                    "title": "Thin or fragile walls detected",
                    "detail": (
                        f"Minimum detected wall thickness is {thick['minWallThicknessMm']} mm "
                        "(recommended ≥ 0.80 mm / 2 perimeter walls)."
                    ),
                }
            )

    if orientation["floatingComponents"] > 0:
        warnings.append(
            {
                "code": "floating_geometry",
                "severity": "high",
                "title": "Floating geometry detected",
                "detail": (
                    f"{orientation['floatingComponents']} disconnected mesh section(s) start above the build plate. "
                    "Supports are required to anchor suspended regions."
                ),
            }
        )

    if orientation["needsSupports"] and not enable_supports:
        warnings.append(
            {
                "code": "unsupported_overhangs",
                "severity": "high",
                "title": "Excessive unsupported overhangs",
                "detail": (
                    f"{orientation['overhangAreaCm2']} cm² overhangs >45° detected with supports disabled."
                ),
            }
        )

    if orientation["isUnstable"]:
        warnings.append(
            {
                "code": "unstable_orientation",
                "severity": "warning",
                "title": "Small bed contact or tall slenderness ratio",
                "detail": (
                    f"Bed contact {orientation['contactAreaCm2']} cm², slenderness {orientation['slendernessRatio']}x, "
                    f"CoG margin {orientation['cogMarginMm']} mm. Brim strongly recommended."
                ),
            }
        )

    if orientation["warpingRisk"] in ("moderate", "high"):
        warnings.append(
            {
                "code": "warping_risk",
                "severity": "info" if orientation["warpingRisk"] == "moderate" else "warning",
                "title": "Potential corner warping",
                "detail": f"Long XY span ({max(dims['xMm'], dims['yMm'])} mm) in {material_id}; outer brim helps bed adhesion.",
            }
        )

    if intended_application == "load_bearing":
        if load_axis == "unknown":
            warnings.append(
                {
                    "code": "unknown_load_direction",
                    "severity": "warning",
                    "title": "Load direction unspecified for load-bearing part",
                    "detail": (
                        "Automated geometry analysis cannot guarantee structural safety without a defined load axis. "
                        "Flagged for manual review; select Maximum Strength + specify load direction."
                    ),
                }
            )
            requires_manual_review = True
        elif orientation["xyStrengthAlignment"] < 0.55:
            warnings.append(
                {
                    "code": "weak_layer_orientation",
                    "severity": "high",
                    "title": "Weak layer adhesion along load axis",
                    "detail": (
                        "Current orientation places tensile stress across horizontal layer seams. "
                        "Switch to Maximum Strength or increase walls/infill."
                    ),
                }
            )
            requires_manual_review = True
        if infill_percent < 40 or wall_loops < 3:
            warnings.append(
                {
                    "code": "low_structural_settings",
                    "severity": "warning",
                    "title": "Light infill/walls for load-bearing use",
                    "detail": "Recommend ≥ 40% infill and ≥ 3 wall perimeters for load-bearing parts.",
                }
            )
        requires_manual_review = True

    if material_id == "TPU" and orientation["needsSupports"] and enable_supports:
        warnings.append(
            {
                "code": "tpu_support_removal",
                "severity": "info",
                "title": "Flexible TPU support adhesion",
                "detail": "Supports printed in 95A TPU bond tightly and require careful trimming.",
            }
        )

    # Smart automated settings recommendations
    recommended_infill = 40 if intended_application == "load_bearing" else (20 if intended_application == "functional" else 15)
    recommended_walls = 4 if intended_application == "load_bearing" else (3 if (thick["minWallThicknessMm"] or 2.0) < 1.2 else 2)
    recommended_brim = "outer_only" if orientation["needsBrim"] else "no_brim"
    recommended_layer = 0.16 if intended_application == "decorative" else 0.20

    status = "blocked" if fatal_blockers else ("warnings" if warnings else "printable")
    return {
        "status": status,
        "canPrint": len(fatal_blockers) == 0,
        "requiresManualReview": requires_manual_review,
        "fatalBlockers": fatal_blockers,
        "warnings": warnings,
        "recommendations": {
            "supportsEnabled": orientation["needsSupports"],
            "supportType": "tree(auto)" if orientation["overhangAreaCm2"] > 2.5 else "normal(auto)",
            "brimType": recommended_brim,
            "brimWidthMm": 6 if orientation["isUnstable"] else 5,
            "wallLoops": recommended_walls,
            "infillPercent": recommended_infill,
            "layerHeightMm": recommended_layer,
        },
    }
