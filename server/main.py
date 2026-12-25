"""Vision2Print Backend Slicing & Quotation API powered by Creality Print 7.3."""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from server.config.settings import (
    ALLOWED_EXTENSIONS,
    ALLOWED_INFILL_PATTERNS,
    CREALITY_PRINT_EXE,
    DATA_DIR,
    FIREBASE_PROJECT_ID,
    MATERIAL_PROFILES,
    MAX_BUILD_PLATES,
    MAX_QUANTITY,
    MAX_UPLOAD_BYTES,
    ORDERS_DIR,
    PRINTER_SPEC,
    QUALITY_PRESETS,
    SLICE_TIMEOUT_SECONDS,
    load_pricing_config,
)
from server.services.auth import verify_firebase_id_token
from server.services.job_manager import PROCESSING_STAGES, job_manager
from server.services.pricing import resolve_machine_hourly_rate, verify_quotation_token

app = FastAPI(
    title="Vision2Print Slicing & Quotation Worker",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
)

allowed_origins = os.environ.get(
    "V2P_ALLOWED_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000",
).split(",")

allowed_origin_regex = os.environ.get(
    "V2P_ALLOWED_ORIGIN_REGEX",
    r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|https://[a-zA-Z0-9-]+\.vercel\.app)$",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in allowed_origins if o.strip()],
    allow_origin_regex=allowed_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type", "ngrok-skip-browser-warning"],
)


class ReanalyzeRequest(BaseModel):
    unitMultiplier: float = 1.0
    unitConfirmed: bool = True
    scalePercent: float = Field(default=100.0, ge=10.0, le=500.0)
    intendedApplication: str = "functional"
    loadAxis: str = "auto"
    criticalSurface: str = "auto"
    material: str = "PLA"


class SliceJobRequest(BaseModel):
    uploadId: str
    unitMultiplier: float = 1.0
    unitConfirmed: bool = False
    scalePercent: float = Field(default=100.0, ge=10.0, le=500.0)
    orientationPreset: str = "recommended"
    intendedApplication: str = "functional"
    loadAxis: str = "auto"
    criticalSurface: str = "auto"
    material: str = "PLA"
    quality: str = "standard"
    layerHeight: Optional[float] = None
    infillPercent: int = Field(default=20, ge=5, le=100)
    infillPattern: str = "gyroid"
    wallLoops: int = Field(default=2, ge=1, le=8)
    topLayers: Optional[int] = None
    bottomLayers: Optional[int] = None
    supportsMode: str = "auto"
    supportType: str = "normal(auto)"
    supportOnBuildPlateOnly: bool = False
    brimMode: str = "auto"
    brimWidthMm: float = Field(default=5.0, ge=2.0, le=15.0)
    raftLayers: int = Field(default=0, ge=0, le=4)
    quantity: int = Field(default=1, ge=1, le=MAX_QUANTITY)


class CartItemValidate(BaseModel):
    fileName: str
    material: str
    quantity: int = Field(ge=1, le=MAX_QUANTITY)
    quotationToken: Dict[str, Any]
    unitPrice: Optional[float] = None
    totalPrice: Optional[float] = None
    materialCost: Optional[float] = None
    machineCost: Optional[float] = None
    otherCharges: Optional[List[Dict[str, Any]]] = None
    otherChargesTotal: Optional[float] = None


class OrderValidateRequest(BaseModel):
    orderNumber: Optional[str] = None
    items: List[CartItemValidate]
    shippingAddress: Optional[Dict[str, Any]] = None


class OpenCrealityPrintItem(BaseModel):
    fileName: str
    fileUrl: Optional[str] = ""
    storagePath: Optional[str] = ""
    storageBucket: Optional[str] = ""


class OpenCrealityPrintRequest(BaseModel):
    orderNumber: str
    items: List[OpenCrealityPrintItem]


@app.get("/api/v1/health")
def health_check() -> Dict[str, Any]:
    pricing_cfg = load_pricing_config()
    hourly = pricing_cfg.get("machineHourlyRateInr")
    mat_rates = pricing_cfg.get("materialCostPerGramInr") or {}
    configured_materials = [
        m
        for m, r in mat_rates.items()
        if isinstance(r, (int, float))
        and not isinstance(r, bool)
        and r >= 0
        and resolve_machine_hourly_rate(pricing_cfg, m) is not None
    ]
    return {
        "status": "ok" if CREALITY_PRINT_EXE else "degraded",
        "slicerAvailable": bool(CREALITY_PRINT_EXE),
        "slicerEngine": CREALITY_PRINT_EXE.parent.name if CREALITY_PRINT_EXE else None,
        "printerModel": PRINTER_SPEC["name"],
        "pricingConfigured": len(configured_materials) > 0,
        "configuredMaterials": configured_materials,
    }


@app.get("/api/v1/capabilities")
def get_capabilities() -> Dict[str, Any]:
    pricing_cfg = load_pricing_config()
    hourly = pricing_cfg.get("machineHourlyRateInr")
    mat_rates = pricing_cfg.get("materialCostPerGramInr") or {}
    return {
        "printer": PRINTER_SPEC,
        "materials": list(MATERIAL_PROFILES.values()),
        "qualities": [
            {
                "id": q.id,
                "label": q.label,
                "layerHeightMm": q.layer_height,
                "defaultTopLayers": q.top_layers,
                "defaultBottomLayers": q.bottom_layers,
            }
            for q in QUALITY_PRESETS.values()
        ],
        "infillPatterns": [{"id": k, "name": v} for k, v in ALLOWED_INFILL_PATTERNS.items()],
        "processingStages": PROCESSING_STAGES,
        "limits": {
            "maxUploadBytes": MAX_UPLOAD_BYTES,
            "maxQuantity": MAX_QUANTITY,
            "maxBuildPlates": MAX_BUILD_PLATES,
            "sliceTimeoutSeconds": SLICE_TIMEOUT_SECONDS,
            "allowedExtensions": sorted(ALLOWED_EXTENSIONS),
        },
        "pricingStatus": {
            "machineHourlyRateConfigured": any(
                resolve_machine_hourly_rate(pricing_cfg, k) is not None for k in MATERIAL_PROFILES
            )
            or (isinstance(hourly, (int, float)) and not isinstance(hourly, bool) and hourly >= 0),
            "machineHourlyRateByMaterialConfigured": {
                k: resolve_machine_hourly_rate(pricing_cfg, k) is not None
                for k in MATERIAL_PROFILES
            },
            "materialsConfigured": {
                k: isinstance(mat_rates.get(k), (int, float))
                and not isinstance(mat_rates.get(k), bool)
                and mat_rates.get(k) >= 0
                for k in MATERIAL_PROFILES
            },
        },
    }


@app.post("/api/v1/analyze")
async def analyze_upload(
    file: UploadFile = File(...),
    unitMultiplier: float = Form(1.0),
    unitConfirmed: bool = Form(False),
) -> Dict[str, Any]:
    fname = Path(file.filename or "").name
    ext = Path(fname).suffix.lower().lstrip(".")
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format '.{ext}'. Upload .STL, .OBJ, or .3MF files.",
        )

    raw_bytes = await file.read()
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded 3D file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File {fname} exceeds maximum size limit ({MAX_UPLOAD_BYTES // (1024 * 1024)} MB).",
        )

    try:
        return job_manager.register_upload(
            file_name=fname,
            raw_bytes=raw_bytes,
            unit_multiplier=unitMultiplier,
            unit_confirmed=unitConfirmed,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/v1/uploads/{upload_id}/preview-mesh")
def get_upload_preview_mesh(upload_id: str) -> Response:
    try:
        raw_bytes = job_manager.get_preview_mesh_bytes(upload_id)
        return Response(
            content=raw_bytes,
            media_type="application/octet-stream",
            headers={"Cache-Control": "private, max-age=3600"},
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/uploads/{upload_id}/reanalyze")
def reanalyze_existing_upload(upload_id: str, body: ReanalyzeRequest) -> Dict[str, Any]:
    try:
        return job_manager.reanalyze_upload(
            upload_id=upload_id,
            unit_multiplier=body.unitMultiplier,
            unit_confirmed=body.unitConfirmed,
            scale_percent=body.scalePercent,
            intended_application=body.intendedApplication,
            load_axis=body.loadAxis,
            critical_surface=body.criticalSurface,
            material=body.material,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/slice-jobs")
def create_slice_job(body: SliceJobRequest) -> Dict[str, Any]:
    try:
        return job_manager.enqueue_slice_job(body.model_dump())
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/v1/slice-jobs/{job_id}")
def get_slice_job_status(job_id: str) -> Dict[str, Any]:
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Slicing job '{job_id}' not found.")
    return job


@app.get("/api/v1/slice-jobs/{job_id}/events")
async def stream_slice_job_events(job_id: str) -> StreamingResponse:
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Slicing job '{job_id}' not found.")

    async def event_stream():
        last_sent = -1
        cond = job_manager.get_job_condition(job_id)
        while True:
            cur = job_manager.get_job(job_id)
            if not cur:
                break
            history = cur.get("stageHistory") or []
            while last_sent + 1 < len(history):
                last_sent += 1
                evt = {"type": "stage", "data": history[last_sent]}
                yield f"data: {json.dumps(evt)}\n\n"

            if cur["status"] in ("completed", "failed"):
                final_evt = {
                    "type": cur["status"],
                    "job": cur,
                }
                yield f"data: {json.dumps(final_evt)}\n\n"
                break

            if cond:
                loop = asyncio.get_running_loop()
                await loop.run_in_executor(None, _wait_cond, cond, 0.5)
            else:
                await asyncio.sleep(0.25)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


_ORDER_COUNTER_LOCK = threading.Lock()
ORDER_COUNTER_PATH = DATA_DIR / ".order_counter"


def allocate_next_order_number() -> str:
    """Allocates sequential order numbers starting from V2P-01 under lock."""
    with _ORDER_COUNTER_LOCK:
        ORDERS_DIR.mkdir(parents=True, exist_ok=True)
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        current = 0
        if ORDER_COUNTER_PATH.exists():
            try:
                current = int(ORDER_COUNTER_PATH.read_text(encoding="utf-8").strip())
            except ValueError:
                current = 0
        nxt = max(1, current + 1)
        while (ORDERS_DIR / f"V2P-{nxt:02d}.json").exists():
            nxt += 1
        ORDER_COUNTER_PATH.write_text(str(nxt), encoding="utf-8")
        return f"V2P-{nxt:02d}"


_DEFAULT_ADMIN_UIDS = {"c5dnfetyndmfzvc2rcb8rgl4jm1", "C5dnFetYnndmfzvc2RCB8rgL4jm1"}


def _sanitize_filename(raw: str, fallback: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", (raw or "").strip()).strip(". ")
    return cleaned or fallback


def _is_allowed_storage_url(url: str) -> bool:
    trimmed = (url or "").strip()
    if not trimmed or any(c in trimmed for c in ("\r", "\n", "\0")):
        return False
    return trimmed.startswith("https://firebasestorage.googleapis.com/") or trimmed.startswith(
        "https://storage.googleapis.com/"
    )


def _is_authorized_admin(auth_user: Dict[str, Any], raw_id_token: str) -> bool:
    uid = str(auth_user.get("uid") or "").strip()
    claims = auth_user.get("claims") or {}
    if claims.get("admin") is True or claims.get("role") == "admin":
        return True

    env_uids = {
        u.strip().lower()
        for u in (os.environ.get("V2P_ADMIN_UIDS") or os.environ.get("VITE_ADMIN_UIDS") or "").split(",")
        if u.strip()
    }
    env_emails = {
        e.strip().lower()
        for e in (os.environ.get("V2P_ADMIN_EMAILS") or os.environ.get("VITE_ADMIN_EMAILS") or "").split(",")
        if e.strip()
    }
    if uid.lower() in {u.lower() for u in _DEFAULT_ADMIN_UIDS} or uid.lower() in env_uids:
        return True
    email = str(auth_user.get("email") or "").strip().lower()
    if email and email in env_emails:
        return True

    # Fallback check: /admins/{uid} document in Firestore using user's bearer token
    if uid and raw_id_token:
        doc_url = (
            f"https://firestore.googleapis.com/v1/projects/{FIREBASE_PROJECT_ID}"
            f"/databases/(default)/documents/admins/{urllib.parse.quote(uid, safe='')}"
        )
        req = urllib.request.Request(
            doc_url,
            headers={
                "Authorization": f"Bearer {raw_id_token}",
                "User-Agent": "Vision2Print-Backend/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError, ValueError):
            pass

    return False


@app.post("/api/v1/open-in-creality-print")
def open_order_in_creality_print(
    body: OpenCrealityPrintRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    """Downloads authorized order CAD files into temp storage and launches Creality Print."""
    try:
        auth_user = verify_firebase_id_token(authorization, required=True)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    raw_token = ""
    if authorization and " " in authorization:
        raw_token = authorization.strip().split(" ", 1)[1].strip()

    if not _is_authorized_admin(auth_user, raw_token):
        raise HTTPException(status_code=403, detail="Admin permissions required to launch Creality Print.")

    if not body.items:
        raise HTTPException(status_code=400, detail="No CAD files provided.")

    if not CREALITY_PRINT_EXE or not CREALITY_PRINT_EXE.exists():
        raise HTTPException(
            status_code=500,
            detail="Creality Print software was not found on this machine.",
        )

    safe_order = _sanitize_filename(body.orderNumber, "order")
    dest_dir = Path(tempfile.gettempdir()) / "Vision2Print" / safe_order
    dest_dir.mkdir(parents=True, exist_ok=True)

    written_paths: List[str] = []
    for idx, item in enumerate(body.items):
        safe_file = _sanitize_filename(item.fileName, f"part_{idx + 1}.stl")
        download_url = (item.fileUrl or "").strip()
        headers = {"User-Agent": "Vision2Print-Backend/1.0"}

        if not _is_allowed_storage_url(download_url):
            if item.storagePath and item.storageBucket:
                download_url = (
                    f"https://firebasestorage.googleapis.com/v0/b/{urllib.parse.quote(item.storageBucket, safe='')}"
                    f"/o/{urllib.parse.quote(item.storagePath, safe='')}?alt=media"
                )
                headers["Authorization"] = f"Firebase {raw_token}"
            else:
                raise HTTPException(
                    status_code=400,
                    detail=f"{safe_file}: Missing or untrusted Firebase Storage URL.",
                )

        req = urllib.request.Request(download_url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
        except urllib.error.HTTPError as exc:
            raise HTTPException(
                status_code=exc.code,
                detail=f"Failed to download {safe_file} from Storage (HTTP {exc.code}).",
            ) from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to download {safe_file}: {exc}",
            ) from exc

        dest_path = dest_dir / safe_file
        dest_path.write_bytes(data)
        written_paths.append(str(dest_path))

    if os.environ.get("V2P_TEST_MODE") != "1":
        had_window_before = _has_creality_window()
        popen_kwargs: Dict[str, Any] = {
            "cwd": str(CREALITY_PRINT_EXE.parent),
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
        }
        if os.name == "nt":
            popen_kwargs["creationflags"] = (
                subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
            )
        proc = subprocess.Popen([str(CREALITY_PRINT_EXE), *written_paths], **popen_kwargs)
        _wait_for_window_open(proc, had_window_before=had_window_before, timeout_sec=20.0)

    return {
        "opened": True,
        "executable": str(CREALITY_PRINT_EXE),
        "openedPaths": written_paths,
    }


def _has_creality_window(target_pid: Optional[int] = None) -> bool:
    if os.name != "nt":
        return False
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    found = False
    wnd_enum_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    class _Rect(ctypes.Structure):
        _fields_ = [
            ("left", ctypes.c_long),
            ("top", ctypes.c_long),
            ("right", ctypes.c_long),
            ("bottom", ctypes.c_long),
        ]

    def _cb(hwnd, _lparam):
        nonlocal found
        if not user32.IsWindowVisible(hwnd):
            return True
        if target_pid is not None:
            pid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value != target_pid:
                return True
        title_len = user32.GetWindowTextLengthW(hwnd)
        if title_len <= 0:
            return True
        buf = ctypes.create_unicode_buffer(title_len + 1)
        user32.GetWindowTextW(hwnd, buf, title_len + 1)
        title = buf.value or ""
        rect = _Rect()
        if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            w = rect.right - rect.left
            h = rect.bottom - rect.top
            if target_pid is not None and w >= 700 and h >= 450:
                found = True
                return False
            if target_pid is None and "creality print" in title.lower() and w >= 700 and h >= 450:
                found = True
                return False
        return True

    user32.EnumWindows(wnd_enum_proc(_cb), 0)
    return found


def _wait_for_window_open(
    proc: subprocess.Popen[bytes],
    *,
    had_window_before: bool = False,
    timeout_sec: float = 20.0,
) -> None:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        rc = proc.poll()
        if rc is not None:
            if had_window_before or rc == 0:
                time.sleep(0.8)
            return
        if _has_creality_window(proc.pid) or (
            not had_window_before and _has_creality_window(None)
        ):
            return
        time.sleep(0.25)


def _wait_cond(cond: Any, timeout: float) -> None:
    with cond:
        cond.wait(timeout=timeout)


@app.post("/api/v1/orders/validate")
def validate_order(
    body: OrderValidateRequest,
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    """Verifies Firebase Auth + server-signed quotation tokens and rejects stale/tampered/unprintable items."""
    try:
        auth_user = verify_firebase_id_token(authorization, required=True)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc

    if not body.items:
        raise HTTPException(status_code=400, detail="Cart is empty.")

    validated_items = []
    grand_material_cost = 0.0
    grand_machine_cost = 0.0
    grand_other_charges = 0.0
    grand_total = 0.0

    for item in body.items:
        try:
            payload = verify_quotation_token(
                token=item.quotationToken,
                expected_material=item.material,
                expected_quantity=item.quantity,
            )
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=f"{item.fileName}: {exc}") from exc

        job = job_manager.get_job(payload["jobId"])
        if not job or job["status"] != "completed" or not job.get("result"):
            raise HTTPException(
                status_code=409,
                detail=f"{item.fileName}: Slicing job no longer available; please re-slice.",
            )

        res = job["result"]
        if not res.get("printable"):
            raise HTTPException(
                status_code=400,
                detail=f"{item.fileName}: Model failed printability checks and cannot be ordered.",
            )

        # Reject frontend price tampering if client numbers diverge from signed server quote
        if item.totalPrice is not None and abs(float(item.totalPrice) - float(payload["totalPrice"])) > 0.02:
            raise HTTPException(
                status_code=409,
                detail=f"{item.fileName}: Price tampering detected. Refresh your quotation.",
            )

        grand_material_cost += float(payload["materialCost"])
        grand_machine_cost += float(payload["machineCost"])
        grand_other_charges += float(payload.get("otherChargesTotal") or 0.0)
        grand_total += float(payload["totalPrice"])

        slicing = res["slicing"]
        validated_items.append(
            {
                "jobId": payload["jobId"],
                "uploadId": payload["uploadId"],
                "fileName": item.fileName,
                "fileFormat": res.get("originalFileFormat"),
                "material": item.material,
                "quantity": item.quantity,
                "requiredPlates": payload["requiredPlates"],
                "originalDimensions": res["geometry"]["originalDimensions"],
                "orientedDimensions": res["orientation"]["selected"]["dimensions"],
                "selectedOrientation": {
                    "preset": res["orientation"]["selectedPreset"],
                    "label": res["orientation"]["selected"]["label"],
                    "eulerDeg": res["orientation"]["selected"]["eulerDeg"],
                    "reasonSummary": res["orientation"]["selected"]["reasonSummary"],
                },
                "appliedConfig": res["appliedConfig"],
                "estimatedPrintTimeSeconds": slicing["estimatedPrintTimeSeconds"],
                "estimatedPrintTimeLabel": slicing["estimatedPrintTimeLabel"],
                "totalFilamentGrams": slicing["totalFilamentGrams"],
                "supportWeightGrams": slicing["supportWeightGrams"],
                "filamentLengthMeters": slicing["filamentLengthMeters"],
                "totalLayerCount": slicing["totalLayerCount"],
                "gcodeReference": {
                    "jobId": payload["jobId"],
                    "gcodeRelativePath": payload["gcodeRelativePath"],
                    "gcodeSha256": payload["gcodeSha256"],
                },
                "profileVersions": slicing["profileVersions"],
                "requiresManualReview": res["safety"]["requiresManualReview"],
                "materialCost": payload["materialCost"],
                "machineCost": payload["machineCost"],
                "otherCharges": payload.get("otherCharges") or [],
                "otherChargesTotal": round(float(payload.get("otherChargesTotal") or 0.0), 2),
                "unitPrice": payload["unitPrice"],
                "totalPrice": payload["totalPrice"],
            }
        )

    order_number = (body.orderNumber or "").strip() or allocate_next_order_number()
    order_record = {
        "orderNumber": order_number,
        "userId": auth_user["uid"],
        "userEmail": auth_user.get("email", ""),
        "validatedAt": int(time.time()),
        "currency": "INR",
        "materialCostTotal": round(grand_material_cost, 2),
        "machineCostTotal": round(grand_machine_cost, 2),
        "otherChargesTotal": round(grand_other_charges, 2),
        "totalAmount": round(grand_total, 2),
        "shippingAddress": body.shippingAddress or {},
        "items": validated_items,
    }
    ORDERS_DIR.mkdir(parents=True, exist_ok=True)
    (ORDERS_DIR / f"{order_number}.json").write_text(json.dumps(order_record, indent=2), encoding="utf-8")

    return order_record
