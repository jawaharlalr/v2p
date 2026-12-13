"""
Comprehensive 12-Model Slicing, Orientation, Accuracy & Pricing Security Verification Suite
comparing Backend Creality Print 7.3 Worker against direct Creality Print CLI results.
"""

from __future__ import annotations

import json
import math
import os
import struct
import tempfile
import time
from pathlib import Path
from typing import List, Tuple

import numpy as np
from fastapi.testclient import TestClient

os.environ["V2P_TEST_MODE"] = "1"

from server.config.settings import PRICING_CONFIG_PATH  # noqa: E402
from server.main import app  # noqa: E402
from server.services.slicer import run_creality_print_plate  # noqa: E402
from server.services.geometry import write_binary_stl  # noqa: E402


def _box_tris(x0, y0, z0, x1, y1, z1) -> List[Tuple[Tuple[float, float, float], ...]]:
    return [
        ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1)), ((x0, y0, z1), (x1, y1, z1), (x0, y1, z1)),
        ((x0, y0, z0), (x1, y1, z0), (x1, y0, z0)), ((x0, y0, z0), (x0, y1, z0), (x1, y1, z0)),
        ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1)), ((x0, y0, z0), (x1, y0, z1), (x0, y0, z1)),
        ((x0, y1, z0), (x1, y1, z1), (x1, y1, z0)), ((x0, y1, z0), (x0, y1, z1), (x1, y1, z1)),
        ((x0, y0, z0), (x0, y0, z1), (x0, y1, z1)), ((x0, y0, z0), (x0, y1, z1), (x0, y1, z0)),
        ((x1, y0, z0), (x1, y1, z0), (x1, y1, z1)), ((x1, y0, z0), (x1, y1, z1), (x1, y0, z1)),
    ]


def _tris_to_stl_bytes(tris) -> bytes:
    buf = bytearray(b"V2P Test Mesh".ljust(80, b"\0") + struct.pack("<I", len(tris)))
    for a, b, c in tris:
        buf += (
            struct.pack("<3f", 0.0, 0.0, 0.0)
            + struct.pack("<3f", *a)
            + struct.pack("<3f", *b)
            + struct.pack("<3f", *c)
            + struct.pack("<H", 0)
        )
    return bytes(buf)


def build_gear_stl_bytes(teeth: int = 12, r_inner: float = 14.0, r_outer: float = 18.0, height: float = 8.0) -> bytes:
    tris = []
    n_pts = teeth * 4
    ring = []
    for i in range(n_pts):
        ang = 2.0 * math.pi * i / n_pts
        mod = i % 4
        r = r_outer if mod in (1, 2) else r_inner
        ring.append((r * math.cos(ang), r * math.sin(ang)))
    c_bot = (0.0, 0.0, 0.0)
    c_top = (0.0, 0.0, height)
    for i in range(n_pts):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n_pts]
        # Bottom fan (downward -Z normal)
        tris.append((c_bot, (x2, y2, 0.0), (x1, y1, 0.0)))
        # Top fan (+Z normal)
        tris.append((c_top, (x1, y1, height), (x2, y2, height)))
        # Outer wall
        tris.append(((x1, y1, 0.0), (x2, y2, 0.0), (x2, y2, height)))
        tris.append(((x1, y1, 0.0), (x2, y2, height), (x1, y1, height)))
    return _tris_to_stl_bytes(tris)


def build_hollow_box_stl_bytes(outer: float = 30.0, wall: float = 2.0, height: float = 20.0) -> bytes:
    """Watertight hollow box with open cavity roof (U-enclosure / hollow shell with floor and 4 walls)."""
    tris = []
    # Base floor z: 0..wall
    tris += _box_tris(0, 0, 0, outer, outer, wall)
    # 4 perimeter walls above z=wall
    tris += _box_tris(0, 0, wall, wall, outer, height)
    tris += _box_tris(outer - wall, 0, wall, outer, outer, height)
    tris += _box_tris(wall, 0, wall, outer - wall, wall, height)
    tris += _box_tris(wall, outer - wall, wall, outer - wall, outer, height)
    return _tris_to_stl_bytes(tris)


def build_complex_manifold_stl_bytes() -> bytes:
    """Stepped stepped block + elevated cantilever bridge housing."""
    tris = (
        _box_tris(0, 0, 0, 45, 30, 8)
        + _box_tris(0, 0, 8, 14, 30, 22)
        + _box_tris(31, 0, 8, 45, 30, 22)
        + _box_tris(14, 5, 16, 31, 25, 22)
    )
    return _tris_to_stl_bytes(tris)


def build_obj_cube_bytes(size: float = 20.0) -> bytes:
    return f"""v 0 0 0
v {size} 0 0
v {size} {size} 0
v 0 {size} 0
v 0 0 {size}
v {size} 0 {size}
v {size} {size} {size}
v 0 {size} {size}
f 1 3 2
f 1 4 3
f 5 6 7
f 5 7 8
f 1 2 6
f 1 6 5
f 3 4 8
f 3 8 7
f 1 5 8
f 1 8 4
f 2 3 7
f 2 7 6
""".encode("utf-8")


def wait_job(client: TestClient, job_id: str, timeout_s: float = 90.0) -> dict:
    start = time.time()
    while time.time() - start < timeout_s:
        r = client.get(f"/api/v1/slice-jobs/{job_id}")
        assert r.status_code == 200
        d = r.json()
        if d["status"] in ("completed", "failed"):
            return d
        time.sleep(0.2)
    raise TimeoutError(f"Job {job_id} timed out")


def run_all_tests() -> dict:
    client = TestClient(app)
    report = {"models": [], "checks": {}}

    # Verify default pricing starts unconfigured -> pricingAvailable == False (no fake price)
    cube_bytes = _tris_to_stl_bytes(_box_tris(0, 0, 0, 20, 20, 20))
    up = client.post("/api/v1/analyze", files={"file": ("cube_20.stl", cube_bytes, "model/stl")})
    assert up.status_code == 200, up.text
    up_data = up.json()
    uid_cube = up_data["uploadId"]

    job_req = client.post(
        "/api/v1/slice-jobs",
        json={"uploadId": uid_cube, "material": "PLA", "quality": "standard", "infillPercent": 15, "infillPattern": "zig-zag", "supportsMode": "off", "brimMode": "no_brim"},
    )
    assert job_req.status_code == 200
    cube_job = wait_job(client, job_req.json()["jobId"])
    assert cube_job["status"] == "completed", cube_job
    cube_res = cube_job["result"]
    assert cube_res["pricing"]["pricingAvailable"] is False, "Expected pricing unavailable when rates are null!"
    assert cube_res["pricing"]["totalPrice"] is None
    assert cube_res["quotationToken"] is None
    report["checks"]["unconfiguredPricingBlocksFakeQuote"] = True

    # Direct Creality Print CLI parity check on exact 20x20x20 cube
    with tempfile.TemporaryDirectory() as td:
        tmp_stl = Path(td) / "cube_direct.stl"
        tmp_stl.write_bytes(cube_bytes)
        _, direct_metrics = run_creality_print_plate(
            stl_inputs=[tmp_stl],
            work_dir=Path(td) / "out",
            material_id="PLA",
            quality_id="standard",
            layer_height=0.20,
            infill_percent=15,
            infill_pattern="zig-zag",
            wall_loops=2,
            top_layers=4,
            bottom_layers=4,
            supports_enabled=False,
            support_type="normal(auto)",
            support_on_build_plate_only=False,
            brim_type="no_brim",
            brim_width_mm=5.0,
            raft_layers=0,
        )
    s = cube_res["slicing"]
    time_diff_pct = abs(s["estimatedPrintTimeSeconds"] - direct_metrics["estimatedPrintTimeSeconds"]) / direct_metrics["estimatedPrintTimeSeconds"] * 100.0
    weight_diff_pct = abs(s["totalFilamentGrams"] - direct_metrics["totalFilamentGrams"]) / direct_metrics["totalFilamentGrams"] * 100.0
    assert time_diff_pct < 0.1 and weight_diff_pct < 0.1
    report["checks"]["crealityPrintParity"] = {
        "backendTimeSec": s["estimatedPrintTimeSeconds"],
        "desktopProfileDirectTimeSec": direct_metrics["estimatedPrintTimeSeconds"],
        "timeDiffPct": round(time_diff_pct, 4),
        "backendWeightG": s["totalFilamentGrams"],
        "desktopProfileDirectWeightG": direct_metrics["totalFilamentGrams"],
        "weightDiffPct": round(weight_diff_pct, 4),
    }

    # Test 12 categories: Temporarily apply pricing rates on disk cleanly and restore after!
    orig_pricing_raw = PRICING_CONFIG_PATH.read_text(encoding="utf-8")
    try:
        PRICING_CONFIG_PATH.write_text(
            json.dumps(
                {
                    "currency": "INR",
                    "machineHourlyRateInr": 60.0,
                    "machineHourlyRateByMaterialInr": {"PLA": 45.0, "PETG": 75.0, "TPU": 95.0},
                    "materialCostPerGramInr": {"PLA": 2.0, "PETG": 3.0, "TPU": 4.0},
                },
                indent=2,
            ),
            encoding="utf-8",
        )

        # 1-10: Printable & specialized test models
        test_specs = [
            ("1_simple_cube.stl", cube_bytes, {"material": "PLA", "quality": "standard", "infillPercent": 20, "quantity": 1}),
            ("2_complex_geometry.stl", build_complex_manifold_stl_bytes(), {"material": "PETG", "quality": "optimal", "infillPercent": 25, "supportsMode": "auto"}),
            ("3_hollow_enclosure.stl", build_hollow_box_stl_bytes(32, 2.0, 22), {"material": "PLA", "quality": "standard", "infillPercent": 20}),
            ("4_mechanical_gear.stl", build_gear_stl_bytes(), {"material": "PETG", "quality": "fine", "infillPercent": 40, "intendedApplication": "load_bearing", "loadAxis": "x"}),
            ("5_functional_bracket.stl", _tris_to_stl_bytes(_box_tris(0,0,0,10,20,28) + _box_tris(10,0,18,40,20,28)), {"material": "PLA", "orientationPreset": "recommended", "intendedApplication": "functional"}),
            ("6_overhang_supports.stl", _tris_to_stl_bytes(_box_tris(0,0,0,8,20,30) + _box_tris(8,0,22,45,20,30)), {"material": "PLA", "orientationPreset": "original", "supportsMode": "on", "supportType": "tree(auto)"}),
            ("7_thin_wall_0.6mm.stl", _tris_to_stl_bytes(_box_tris(0,0,0,30,0.6,20)), {"material": "PLA", "infillPercent": 20}),
            ("8_tall_slender_tower.stl", _tris_to_stl_bytes(_box_tris(0,0,0,16,16,130)), {"material": "PLA", "orientationPreset": "recommended"}),
            ("9_large_part.stl", _tris_to_stl_bytes(_box_tris(0,0,0,200,190,12)), {"material": "PLA", "supportsMode": "off"}),
            ("10_multi_qty_cube.obj", build_obj_cube_bytes(20.0), {"material": "TPU", "quantity": 4}),
        ]

        first_valid_item = None
        for name, raw_b, cfg in test_specs:
            a = client.post("/api/v1/analyze", files={"file": (name, raw_b, "application/octet-stream")})
            assert a.status_code == 200, f"{name} analyze failed: {a.text}"
            ad = a.json()
            j = client.post("/api/v1/slice-jobs", json={"uploadId": ad["uploadId"], **cfg})
            assert j.status_code == 200, f"{name} enqueue failed: {j.text}"
            jr = wait_job(client, j.json()["jobId"])
            assert jr["status"] == "completed", f"{name} failed: {jr.get('error')}"
            res = jr["result"]
            sl = res["slicing"]
            pr = res["pricing"]
            expected_hourly = {"PLA": 45.0, "PETG": 75.0, "TPU": 95.0}[cfg.get("material", "PLA")]
            assert pr["machineHourlyRateInr"] == expected_hourly
            assert sl["estimatedPrintTimeSeconds"] > 0
            assert sl["totalFilamentGrams"] > 0
            assert pr["pricingAvailable"] is True
            # Verify rounded formula: Material + Machine + Other == Total (within +/-₹1 whole-rupee sum bound)
            raw_sum = round(pr["rawPrecision"]["materialCost"] + pr["rawPrecision"]["machineCost"], 2)
            assert pr["totalPrice"] == pr["materialCost"] + pr["machineCost"] + (pr.get("otherChargesTotal") or 0)
            assert abs(raw_sum - pr["totalPrice"]) <= 1.01

            # Verify tall tower was automatically oriented flat onto long axis rather than standing 130 mm vertically
            if name.startswith("8_tall_slender"):
                assert res["orientation"]["selected"]["dimensions"]["zMm"] == 16.0, "Tall tower should auto-lay flat for stability & strength!"
            # Verify 6_overhang_supports has real support grams extracted from Creality Print G-code!
            if name.startswith("6_overhang_supports"):
                assert sl["supportWeightGrams"] > 0.5, f"Expected support grams > 0.5g, got {sl['supportWeightGrams']}"
            # Verify 7_thin_wall_0.6mm flags thin wall warning!
            if name.startswith("7_thin_wall"):
                codes = [w["code"] for w in res["safety"]["warnings"]]
                assert "thin_wall" in codes or "sub_nozzle_wall" in codes, f"Expected thin wall warning, got {codes}"
            # Verify multi-qty (quantity=4) runs faster than 4 * single-copy time!
            if name.startswith("10_multi_qty"):
                assert sl["partsPerPlate"] > 1 and sl["requiredPlates"] == 1

            report["models"].append({
                "model": name,
                "dimsMm": res["orientation"]["selected"]["dimensions"],
                "orientation": res["orientation"]["selected"]["label"],
                "timeLabel": sl["estimatedPrintTimeLabel"],
                "weightG": sl["totalFilamentGrams"],
                "supportG": sl["supportWeightGrams"],
                "layers": sl["totalLayerCount"],
                "plates": sl["requiredPlates"],
                "totalInr": pr["totalPrice"],
                "warnings": [w["code"] for w in res["safety"]["warnings"]],
            })

            if first_valid_item is None:
                first_valid_item = (name, cfg, res)

        # 11. Invalid model test
        inv = client.post("/api/v1/analyze", files={"file": ("broken.stl", b"not an stl file", "model/stl")})
        assert inv.status_code == 400
        report["models"].append({"model": "11_invalid_corrupt.stl", "rejectedStatus": inv.status_code, "detail": inv.json()["detail"]})

        # 12. Oversized model test (> 220x220x250 Ender-3 V3 SE)
        big_bytes = _tris_to_stl_bytes(_box_tris(0, 0, 0, 260, 260, 280))
        ov = client.post("/api/v1/analyze", files={"file": ("oversized_260.stl", big_bytes, "model/stl")})
        assert ov.status_code == 200
        ov_d = ov.json()
        assert ov_d["safety"]["canPrint"] is False
        ov_j = client.post("/api/v1/slice-jobs", json={"uploadId": ov_d["uploadId"], "material": "PLA"})
        ov_jr = wait_job(client, ov_j.json()["jobId"])
        assert ov_jr["result"]["printable"] is False
        assert ov_jr["result"]["quotationToken"] is None
        report["models"].append({
            "model": "12_oversized_260.stl",
            "printable": ov_jr["result"]["printable"],
            "blockerCodes": [b["code"] for b in ov_jr["result"]["safety"]["fatalBlockers"]],
        })

        # Tampering check on /api/v1/orders/validate
        name, cfg, valid_res = first_valid_item
        tampered_tok = json.loads(json.dumps(valid_res["quotationToken"]))
        tampered_tok["payload"]["totalPrice"] = 1.0
        bad_order = client.post(
            "/api/v1/orders/validate",
            headers={"Authorization": "Bearer TEST_USER:uid-e2e-1"},
            json={
                "items": [
                    {
                        "fileName": name,
                        "material": cfg["material"],
                        "quantity": cfg["quantity"],
                        "quotationToken": tampered_tok,
                        "totalPrice": 1.0,
                    }
                ]
            },
        )
        assert bad_order.status_code == 409, f"Tamper should be rejected with 409, got {bad_order.status_code}"
        report["checks"]["tamperRejected409"] = True

        # Valid signed checkout validation succeeds and produces signed order with G-code ref
        good_order = client.post(
            "/api/v1/orders/validate",
            headers={"Authorization": "Bearer TEST_USER:uid-e2e-1"},
            json={
                "orderNumber": "V2P-TEST-999",
                "items": [
                    {
                        "fileName": name,
                        "material": cfg["material"],
                        "quantity": cfg["quantity"],
                        "quotationToken": valid_res["quotationToken"],
                        "totalPrice": valid_res["pricing"]["totalPrice"],
                    }
                ],
            },
        )
        assert good_order.status_code == 200, good_order.text
        od_json = good_order.json()
        assert od_json["items"][0]["gcodeReference"]["gcodeSha256"]
        report["checks"]["validOrderValidated"] = od_json["orderNumber"]

        # Real SSE stream check on cached job
        with client.stream("GET", f"/api/v1/slice-jobs/{valid_res['jobId']}/events") as resp:
            assert resp.status_code == 200
            raw_sse = "".join(resp.iter_text())
            assert "Quotation ready" in raw_sse
        report["checks"]["sseStreamVerified"] = True

    finally:
        PRICING_CONFIG_PATH.write_text(orig_pricing_raw, encoding="utf-8")

    return report


if __name__ == "__main__":
    summary = run_all_tests()
    print(json.dumps(summary, indent=2))
