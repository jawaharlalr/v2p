"""Asynchronous slicing job queue, real-time 14-stage tracking, and upload registry."""

from __future__ import annotations

import hashlib
import json
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional

from server.config.settings import (
    ALLOWED_INFILL_PATTERNS,
    JOBS_DIR,
    MATERIAL_PROFILES,
    MAX_CONCURRENT_SLICES,
    MAX_QUANTITY,
    PRINTER_SPEC,
    QUALITY_PRESETS,
    UPLOADS_DIR,
    ensure_directories,
)
from server.services.geometry import (
    analyze_geometry,
    build_preview_mesh_bytes,
    build_preview_positions,
)
from server.services.orientation import analyze_orientations, build_safety_and_recommendations
from server.services.pricing import (
    build_quotation_token,
    calculate_server_pricing,
    format_duration_hms,
)
from server.services.slicer import (
    build_config_cache_key,
    evaluate_shortlisted_orientations_with_slicer,
    execute_slice_with_cache,
)

PROCESSING_STAGES: List[str] = [
    "Uploading model",
    "Validating file",
    "Analyzing geometry",
    "Calculating model dimensions",
    "Checking printability",
    "Analyzing print orientations",
    "Selecting recommended orientation",
    "Preparing printer profile",
    "Generating supports",
    "Slicing model",
    "Calculating printing time",
    "Calculating filament consumption",
    "Generating quotation",
    "Quotation ready",
]


class SlicingJobManager:
    def __init__(self) -> None:
        ensure_directories()
        self._lock = threading.Lock()
        self._jobs: Dict[str, Dict[str, Any]] = {}
        self._active_by_cache_key: Dict[str, str] = {}
        self._executor = ThreadPoolExecutor(max_workers=MAX_CONCURRENT_SLICES, thread_name_prefix="v2p-job")

    def register_upload(
        self,
        file_name: str,
        raw_bytes: bytes,
        unit_multiplier: float = 1.0,
        unit_confirmed: bool = False,
    ) -> Dict[str, Any]:
        """Saves original untouched upload and executes initial geometry + orientation analysis."""
        stages_trace: List[Dict[str, Any]] = []

        def record_stage(name: str) -> None:
            idx = PROCESSING_STAGES.index(name) + 1 if name in PROCESSING_STAGES else 0
            stages_trace.append(
                {
                    "stageIndex": idx,
                    "totalStages": len(PROCESSING_STAGES),
                    "stageName": name,
                    "timestamp": time.time(),
                }
            )

        record_stage("Uploading model")
        record_stage("Validating file")

        upload_sha = hashlib.sha256(raw_bytes).hexdigest()
        upload_id = f"up-{upload_sha[:16]}-{uuid.uuid4().hex[:6]}"
        upload_dir = UPLOADS_DIR / upload_id
        upload_dir.mkdir(parents=True, exist_ok=True)

        ext = Path(file_name).suffix.lower() or ".stl"
        orig_path = upload_dir / f"original{ext}"
        orig_path.write_bytes(raw_bytes)

        record_stage("Analyzing geometry")
        parsed_mesh, geom_report = analyze_geometry(
            file_name=file_name,
            data=raw_bytes,
            unit_multiplier=unit_multiplier,
            unit_confirmed=unit_confirmed,
        )
        record_stage("Calculating model dimensions")
        record_stage("Checking printability")
        record_stage("Analyzing print orientations")

        orient_analysis = analyze_orientations(
            triangles=parsed_mesh.triangles,
            geometry_report=geom_report,
            scale_factor=1.0,
            intended_application="functional",
            load_axis="auto",
            critical_surface="auto",
            material_id="PLA",
        )
        rec_cand = orient_analysis["presets"]["recommended"]
        safety = build_safety_and_recommendations(
            geometry_report=geom_report,
            orientation=rec_cand,
            material_id="PLA",
            quality_id="standard",
            infill_percent=20,
            wall_loops=2,
            intended_application="functional",
            load_axis="auto",
            critical_surface="auto",
            enable_supports=rec_cand["needsSupports"],
            brim_mode="auto",
            layer_height=0.20,
        )

        # Persist non-array metadata on disk for upload recovery
        meta = {
            "uploadId": upload_id,
            "originalFileName": Path(file_name).name,
            "originalExt": ext.lstrip("."),
            "originalFilePath": str(orig_path),
            "originalSha256": upload_sha,
            "unitMultiplier": unit_multiplier,
            "unitConfirmed": unit_confirmed,
            "createdAt": int(time.time()),
            "geometry": {
                k: v
                for k, v in geom_report.items()
                if k not in ("faceNormals", "faceAreasMm2", "triComponentIds")
            },
        }
        (upload_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

        res: Dict[str, Any] = {
            "uploadId": upload_id,
            "originalSha256": upload_sha,
            "geometry": meta["geometry"],
            "unitAmbiguity": geom_report["unitAmbiguity"],
            "safety": safety,
            "orientations": {
                k: {
                    kk: vv
                    for kk, vv in v.items()
                    if kk != "_placedTris"
                }
                for k, v in orient_analysis["presets"].items()
            },
            "anyFitsBuildVolume": orient_analysis["anyFitsBuildVolume"],
            "stagesCompleted": stages_trace,
        }
        if meta["originalExt"] == "3mf":
            preview_path = upload_dir / "preview_cad.f32"
            preview_path.write_bytes(build_preview_mesh_bytes(parsed_mesh.triangles))
            res["previewMeshUrl"] = f"/api/v1/uploads/{upload_id}/preview-mesh"
            inline_positions = build_preview_positions(parsed_mesh.triangles)
            if inline_positions:
                res["previewPositions"] = inline_positions
        return res

    def get_preview_mesh_bytes(self, upload_id: str) -> bytes:
        upload_dir = UPLOADS_DIR / upload_id
        meta_path = upload_dir / "meta.json"
        if not meta_path.exists():
            raise FileNotFoundError(f"Upload session '{upload_id}' not found.")
        preview_path = upload_dir / "preview_cad.f32"
        if preview_path.exists():
            return preview_path.read_bytes()
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        raw_bytes = Path(meta["originalFilePath"]).read_bytes()
        parsed_mesh, _ = analyze_geometry(
            file_name=meta["originalFileName"],
            data=raw_bytes,
            unit_multiplier=float(meta.get("unitMultiplier", 1.0)),
            unit_confirmed=bool(meta.get("unitConfirmed", False)),
        )
        raw_f32 = build_preview_mesh_bytes(parsed_mesh.triangles)
        preview_path.write_bytes(raw_f32)
        return raw_f32

    def reanalyze_upload(
        self,
        upload_id: str,
        unit_multiplier: float = 1.0,
        unit_confirmed: bool = True,
        scale_percent: float = 100.0,
        intended_application: str = "functional",
        load_axis: str = "auto",
        critical_surface: str = "auto",
        material: str = "PLA",
    ) -> Dict[str, Any]:
        meta_path = UPLOADS_DIR / upload_id / "meta.json"
        if not meta_path.exists():
            raise FileNotFoundError(f"Upload session '{upload_id}' not found or expired.")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        orig_path = Path(meta["originalFilePath"])
        raw_bytes = orig_path.read_bytes()

        parsed_mesh, geom_report = analyze_geometry(
            file_name=meta["originalFileName"],
            data=raw_bytes,
            unit_multiplier=unit_multiplier,
            unit_confirmed=unit_confirmed,
        )
        scale_factor = max(0.1, min(5.0, float(scale_percent) / 100.0))
        orient_analysis = analyze_orientations(
            triangles=parsed_mesh.triangles,
            geometry_report=geom_report,
            scale_factor=scale_factor,
            intended_application=intended_application,
            load_axis=load_axis,
            critical_surface=critical_surface,
            material_id=material,
        )
        rec_cand = orient_analysis["presets"]["recommended"]
        safety = build_safety_and_recommendations(
            geometry_report=geom_report,
            orientation=rec_cand,
            material_id=material,
            quality_id="standard",
            infill_percent=20,
            wall_loops=2,
            intended_application=intended_application,
            load_axis=load_axis,
            critical_surface=critical_surface,
            enable_supports=rec_cand["needsSupports"],
            brim_mode="auto",
            layer_height=0.20,
        )

        meta["unitMultiplier"] = unit_multiplier
        meta["unitConfirmed"] = unit_confirmed
        meta["geometry"] = {
            k: v
            for k, v in geom_report.items()
            if k not in ("faceNormals", "faceAreasMm2", "triComponentIds")
        }
        meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

        return {
            "uploadId": upload_id,
            "geometry": meta["geometry"],
            "unitAmbiguity": geom_report["unitAmbiguity"],
            "safety": safety,
            "orientations": {
                k: {kk: vv for kk, vv in v.items() if kk != "_placedTris"}
                for k, v in orient_analysis["presets"].items()
            },
            "anyFitsBuildVolume": orient_analysis["anyFitsBuildVolume"],
        }

    def enqueue_slice_job(self, params: Dict[str, Any]) -> Dict[str, Any]:
        upload_id = str(params["uploadId"])
        meta_path = UPLOADS_DIR / upload_id / "meta.json"
        if not meta_path.exists():
            raise FileNotFoundError(f"Upload session '{upload_id}' not found.")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))

        material = params.get("material", "PLA")
        if material not in MATERIAL_PROFILES:
            raise ValueError(f"Unsupported material '{material}'. Only PLA, PETG, and TPU are supported.")

        quality_id = params.get("quality", "standard")
        if quality_id not in QUALITY_PRESETS:
            quality_id = "standard"
        preset = QUALITY_PRESETS[quality_id]

        infill_pattern = params.get("infillPattern", "gyroid")
        if infill_pattern not in ALLOWED_INFILL_PATTERNS:
            infill_pattern = "gyroid"

        request_sig = hashlib.sha256(
            json.dumps(
                {
                    "sha": meta["originalSha256"],
                    "unitMult": params.get("unitMultiplier", meta.get("unitMultiplier", 1.0)),
                    "scalePercent": params.get("scalePercent", 100),
                    "orientationPreset": params.get("orientationPreset", "recommended"),
                    "intendedApplication": params.get("intendedApplication", "functional"),
                    "loadAxis": params.get("loadAxis", "auto"),
                    "criticalSurface": params.get("criticalSurface", "auto"),
                    "material": material,
                    "quality": quality_id,
                    "layerHeight": params.get("layerHeight", preset.layer_height),
                    "infillPercent": params.get("infillPercent", 20),
                    "infillPattern": infill_pattern,
                    "wallLoops": params.get("wallLoops", 2),
                    "topLayers": params.get("topLayers", preset.top_layers),
                    "bottomLayers": params.get("bottomLayers", preset.bottom_layers),
                    "supportsMode": params.get("supportsMode", "auto"),
                    "supportType": params.get("supportType", "normal(auto)"),
                    "supportOnBuildPlateOnly": params.get("supportOnBuildPlateOnly", False),
                    "brimMode": params.get("brimMode", "auto"),
                    "brimWidthMm": params.get("brimWidthMm", 5.0),
                    "raftLayers": params.get("raftLayers", 0),
                    "quantity": params.get("quantity", 1),
                },
                sort_keys=True,
            ).encode("utf-8")
        ).hexdigest()[:20]

        with self._lock:
            existing_job_id = self._active_by_cache_key.get(request_sig)
            if existing_job_id and existing_job_id in self._jobs:
                job = self._jobs[existing_job_id]
                if job["status"] in ("queued", "processing"):
                    return {"jobId": existing_job_id, "deduplicated": True}

            job_id = f"job-{uuid.uuid4().hex[:12]}"
            cond = threading.Condition()
            self._jobs[job_id] = {
                "jobId": job_id,
                "uploadId": upload_id,
                "status": "queued",
                "currentStage": "Analyzing geometry",
                "stageIndex": 3,
                "totalStages": len(PROCESSING_STAGES),
                "stageHistory": [],
                "result": None,
                "error": None,
                "createdAt": time.time(),
                "_cond": cond,
            }
            self._active_by_cache_key[request_sig] = job_id

        self._executor.submit(self._run_job, job_id, request_sig, meta, params)
        return {"jobId": job_id, "deduplicated": False}

    def _emit(self, job_id: str, stage_name: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            idx = PROCESSING_STAGES.index(stage_name) + 1 if stage_name in PROCESSING_STAGES else job["stageIndex"]
            job["status"] = "completed" if stage_name == "Quotation ready" else "processing"
            job["currentStage"] = stage_name
            job["stageIndex"] = idx
            if not job["stageHistory"] or job["stageHistory"][-1]["stageName"] != stage_name:
                job["stageHistory"].append(
                    {
                        "stageIndex": idx,
                        "totalStages": len(PROCESSING_STAGES),
                        "stageName": stage_name,
                        "timestamp": round(time.time(), 3),
                    }
                )
            cond = job["_cond"]
        with cond:
            cond.notify_all()

    def _run_job(self, job_id: str, request_sig: str, meta: Dict[str, Any], params: Dict[str, Any]) -> None:
        try:
            orig_path = Path(meta["originalFilePath"])
            raw_bytes = orig_path.read_bytes()
            unit_mult = float(params.get("unitMultiplier", meta.get("unitMultiplier", 1.0)))
            unit_conf = bool(params.get("unitConfirmed", meta.get("unitConfirmed", False)))

            self._emit(job_id, "Analyzing geometry")
            parsed_mesh, geom_report = analyze_geometry(
                file_name=meta["originalFileName"],
                data=raw_bytes,
                unit_multiplier=unit_mult,
                unit_confirmed=unit_conf,
            )

            self._emit(job_id, "Calculating model dimensions")
            scale_pct = max(10.0, min(500.0, float(params.get("scalePercent", 100))))
            scale_factor = scale_pct / 100.0

            intended_app = params.get("intendedApplication", "functional")
            if intended_app not in ("decorative", "functional", "load_bearing"):
                intended_app = "functional"
            load_axis = params.get("loadAxis", "auto")
            critical_surface = params.get("criticalSurface", "auto")
            material = params.get("material", "PLA")
            quality_id = params.get("quality", "standard")
            preset = QUALITY_PRESETS.get(quality_id, QUALITY_PRESETS["standard"])
            layer_h = float(params.get("layerHeight") or preset.layer_height)
            infill_pct = max(5, min(100, int(params.get("infillPercent", 20))))
            infill_pattern = params.get("infillPattern", "gyroid")
            wall_loops = max(1, min(8, int(params.get("wallLoops", 2))))
            top_layers = max(2, min(10, int(params.get("topLayers") or preset.top_layers)))
            bottom_layers = max(2, min(10, int(params.get("bottomLayers") or preset.bottom_layers)))
            qty = max(1, min(MAX_QUANTITY, int(params.get("quantity", 1))))
            orient_preset = params.get("orientationPreset", "recommended")

            self._emit(job_id, "Checking printability")
            self._emit(job_id, "Analyzing print orientations")
            orient_analysis = analyze_orientations(
                triangles=parsed_mesh.triangles,
                geometry_report=geom_report,
                scale_factor=scale_factor,
                intended_application=intended_app,
                load_axis=load_axis,
                critical_surface=critical_surface,
                material_id=material,
            )

            if not orient_analysis["anyFitsBuildVolume"]:
                # Blocked cleanly BEFORE invoking Creality Print CLI on impossible volume
                orig_c = orient_analysis["presets"]["original"]
                safety = build_safety_and_recommendations(
                    geometry_report=geom_report,
                    orientation=orig_c,
                    material_id=material,
                    quality_id=quality_id,
                    infill_percent=infill_pct,
                    wall_loops=wall_loops,
                    intended_application=intended_app,
                    load_axis=load_axis,
                    critical_surface=critical_surface,
                    enable_supports=False,
                    brim_mode="auto",
                    layer_height=layer_h,
                )
                result = {
                    "jobId": job_id,
                    "uploadId": meta["uploadId"],
                    "printable": False,
                    "printer": PRINTER_SPEC,
                    "geometry": {
                        k: v
                        for k, v in geom_report.items()
                        if k not in ("faceNormals", "faceAreasMm2", "triComponentIds")
                    },
                    "unitAmbiguity": geom_report["unitAmbiguity"],
                    "orientation": {
                        "selectedPreset": "original",
                        "selected": {kk: vv for kk, vv in orig_c.items() if kk != "_placedTris"},
                        "presets": {},
                    },
                    "safety": safety,
                    "slicing": None,
                    "pricing": {
                        "pricingAvailable": False,
                        "currency": "INR",
                        "unavailableReason": "Model exceeds printer build volume and cannot be sliced.",
                    },
                    "quotationToken": None,
                }
                self._finish_job(job_id, request_sig, result=result)
                return

            # Decide support/brim resolution respecting 'auto' recommendations or explicit user choices
            rec_prelim = orient_analysis["presets"].get(orient_preset) or orient_analysis["presets"]["recommended"]
            supports_mode = params.get("supportsMode", "auto")
            supports_enabled = rec_prelim["needsSupports"] if supports_mode == "auto" else bool(supports_mode == "on")
            support_type = params.get("supportType", "tree(auto)" if rec_prelim["overhangAreaCm2"] > 2.5 else "normal(auto)")
            brim_mode = params.get("brimMode", "auto")
            if brim_mode == "auto":
                brim_type = "outer_only" if rec_prelim["needsBrim"] else "no_brim"
                brim_width = 6.0 if rec_prelim["isUnstable"] else 5.0
            else:
                brim_type = brim_mode if brim_mode in ("no_brim", "outer_only", "outer_and_inner") else "no_brim"
                brim_width = float(params.get("brimWidthMm", 5.0))
            raft_layers = int(params.get("raftLayers", 0))

            eval_cfg = {
                "scalePercent": scale_pct,
                "material": material,
                "quality": quality_id,
                "layerHeight": layer_h,
                "infillPercent": infill_pct,
                "infillPattern": infill_pattern,
                "wallLoops": wall_loops,
                "topLayers": top_layers,
                "bottomLayers": bottom_layers,
                "supportsEnabled": supports_enabled,
                "supportType": support_type,
                "supportOnBuildPlateOnly": bool(params.get("supportOnBuildPlateOnly", False)),
                "brimType": brim_type,
                "brimWidthMm": brim_width,
                "raftLayers": raft_layers,
                "quantity": qty,
            }

            # Evaluate shortlisted unique orientations using ACTUAL Creality Print slicing
            eval_out = evaluate_shortlisted_orientations_with_slicer(
                upload_sha256=meta["originalSha256"],
                unit_multiplier=unit_mult,
                orientation_analysis=orient_analysis,
                base_config=eval_cfg,
                selected_preset=orient_preset,
                emit_stage=lambda s: self._emit(job_id, s),
            )
            chosen_cand = eval_out["chosenCandidate"]

            # Recompute auto supports/brim specifically for chosen orientation before final slice
            if supports_mode == "auto":
                eval_cfg["supportsEnabled"] = chosen_cand["needsSupports"]
                eval_cfg["supportType"] = "tree(auto)" if chosen_cand["overhangAreaCm2"] > 2.5 else "normal(auto)"
            if brim_mode == "auto":
                eval_cfg["brimType"] = "outer_only" if chosen_cand["needsBrim"] else "no_brim"
                eval_cfg["brimWidthMm"] = 6.0 if chosen_cand["isUnstable"] else 5.0

            final_cache_key = build_config_cache_key(
                original_sha256=meta["originalSha256"],
                unit_multiplier=unit_mult,
                orientation_rot_matrix=chosen_cand["rotationMatrix"],
                config=eval_cfg,
            )

            slice_res = execute_slice_with_cache(
                cache_key=final_cache_key,
                job_id=job_id,
                placed_tris=chosen_cand["_placedTris"],
                oriented_dims=chosen_cand["dimensions"],
                config=eval_cfg,
                emit_stage=lambda s: self._emit(job_id, s),
            )

            safety = build_safety_and_recommendations(
                geometry_report=geom_report,
                orientation=chosen_cand,
                material_id=material,
                quality_id=quality_id,
                infill_percent=infill_pct,
                wall_loops=wall_loops,
                intended_application=intended_app,
                load_axis=load_axis,
                critical_surface=critical_surface,
                enable_supports=eval_cfg["supportsEnabled"],
                brim_mode=brim_mode,
                layer_height=layer_h,
            )

            self._emit(job_id, "Generating quotation")
            pricing = calculate_server_pricing(
                material_id=material,
                total_filament_grams=slice_res["totalFilamentGrams"],
                estimated_print_time_seconds=slice_res["estimatedPrintTimeSeconds"],
                quantity=qty,
            )
            token = build_quotation_token(
                job_id=job_id,
                upload_id=meta["uploadId"],
                original_sha256=meta["originalSha256"],
                cache_key=final_cache_key,
                gcode_sha256=slice_res["gcodeSha256"],
                gcode_rel_path=slice_res["gcodeRelativePath"],
                material_id=material,
                quantity=qty,
                required_plates=slice_res["requiredPlates"],
                slice_result=slice_res,
                pricing_result=pricing,
                can_print=safety["canPrint"],
            )

            slice_res_with_labels = dict(slice_res)
            slice_res_with_labels["estimatedPrintTimeLabel"] = format_duration_hms(
                slice_res["estimatedPrintTimeSeconds"]
            )
            slice_res_with_labels["perUnitPrintTimeLabel"] = format_duration_hms(
                slice_res["perUnitPrintTimeSeconds"]
            )
            slice_res_with_labels["timeNotice"] = (
                "Slicer-estimated printing time from generated toolpaths. "
                "Actual physical print duration may differ slightly due to heat-up stabilization "
                "and bed calibration."
            )

            result = {
                "jobId": job_id,
                "uploadId": meta["uploadId"],
                "originalFileName": meta["originalFileName"],
                "originalFileFormat": meta["originalExt"],
                "printable": safety["canPrint"],
                "printer": PRINTER_SPEC,
                "appliedConfig": eval_cfg,
                "geometry": {
                    k: v
                    for k, v in geom_report.items()
                    if k not in ("faceNormals", "faceAreasMm2", "triComponentIds")
                },
                "unitAmbiguity": geom_report["unitAmbiguity"],
                "orientation": {
                    "selectedPreset": eval_out["chosenPreset"],
                    "selected": {kk: vv for kk, vv in chosen_cand.items() if kk != "_placedTris"},
                    "presets": eval_out["presetSummaries"],
                },
                "safety": safety,
                "slicing": slice_res_with_labels,
                "pricing": pricing,
                "quotationToken": token,
            }

            # Save snapshot to jobs/<jobId>/snapshot.json for order lookup
            job_dir = JOBS_DIR / job_id
            job_dir.mkdir(parents=True, exist_ok=True)
            (job_dir / "snapshot.json").write_text(json.dumps(result, indent=2), encoding="utf-8")

            self._emit(job_id, "Quotation ready")
            self._finish_job(job_id, request_sig, result=result)
        except Exception as exc:
            self._finish_job(job_id, request_sig, error=str(exc))

    def _finish_job(
        self,
        job_id: str,
        request_sig: str,
        result: Optional[Dict[str, Any]] = None,
        error: Optional[str] = None,
    ) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            if error:
                job["status"] = "failed"
                job["error"] = error
            else:
                job["status"] = "completed"
                job["result"] = result
            if self._active_by_cache_key.get(request_sig) == job_id:
                del self._active_by_cache_key[request_sig]
            cond = job["_cond"]
        with cond:
            cond.notify_all()

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            job = self._jobs.get(job_id)
            if job:
                return {k: v for k, v in job.items() if k != "_cond"}
        snap_path = JOBS_DIR / job_id / "snapshot.json"
        if snap_path.exists():
            snap = json.loads(snap_path.read_text(encoding="utf-8"))
            return {
                "jobId": job_id,
                "status": "completed",
                "currentStage": "Quotation ready",
                "stageIndex": len(PROCESSING_STAGES),
                "totalStages": len(PROCESSING_STAGES),
                "stageHistory": [],
                "result": snap,
                "error": None,
            }
        return None

    def get_job_condition(self, job_id: str) -> Optional[threading.Condition]:
        with self._lock:
            job = self._jobs.get(job_id)
            return job["_cond"] if job else None


job_manager = SlicingJobManager()
