"""Backend configuration, equipment profile discovery, and pricing rate loader."""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional

ROOT_DIR = Path(__file__).resolve().parents[2]
SERVER_DIR = ROOT_DIR / "server"
CONFIG_DIR = SERVER_DIR / "config"
DATA_DIR = SERVER_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
JOBS_DIR = DATA_DIR / "jobs"
ORDERS_DIR = DATA_DIR / "orders"
PRICING_CONFIG_PATH = CONFIG_DIR / "pricing.json"
HMAC_SECRET_PATH = DATA_DIR / ".hmac_secret"

ALLOWED_EXTENSIONS = {"stl", "obj", "3mf"}
MAX_UPLOAD_BYTES = int(os.environ.get("V2P_MAX_UPLOAD_BYTES", 100 * 1024 * 1024))
SLICE_TIMEOUT_SECONDS = int(os.environ.get("V2P_SLICE_TIMEOUT_SEC", 90))
MAX_CONCURRENT_SLICES = int(os.environ.get("V2P_MAX_CONCURRENT_SLICES", 2))
MAX_QUANTITY = 200
MAX_BUILD_PLATES = 50
JOB_TTL_SECONDS = 3600 * 12

FIREBASE_PROJECT_ID = os.environ.get(
    "REACT_APP_FIREBASE_PROJECT_ID", "protospark-works-97e13"
)

PRINTER_SPEC = {
    "id": "creality-ender-3-v3-se",
    "name": "Creality Ender-3 V3 SE",
    "technology": "FDM",
    "buildVolumeMm": {"x": 220.0, "y": 220.0, "z": 250.0},
    "nozzleDiameterMm": 0.4,
    "filamentDiameterMm": 1.75,
    "bedClearanceMarginMm": 8.0,
    "partSpacingMm": 6.0,
    "minPrintableWallMm": 0.8,
    "minFeatureMm": 0.4,
}


def find_creality_print_install() -> Optional[Path]:
    env_exe = os.environ.get("CREALITY_PRINT_EXE")
    candidates = []
    if env_exe:
        candidates.append(Path(env_exe))
    program_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Creality"
    if program_files.exists():
        for folder in sorted(program_files.glob("Creality Print*"), reverse=True):
            exe = folder / "CrealityPrint.exe"
            if exe.exists():
                candidates.append(exe)
    for c in candidates:
        if c.exists():
            return c
    return None


CREALITY_PRINT_EXE = find_creality_print_install()
CREALITY_PROFILES_DIR = (
    CREALITY_PRINT_EXE.parent / "resources" / "profiles" / "Creality"
    if CREALITY_PRINT_EXE
    else None
)


@dataclass(frozen=True)
class ProcessPreset:
    id: str
    label: str
    layer_height: float
    profile_filename: str
    top_layers: int
    bottom_layers: int


QUALITY_PRESETS: Dict[str, ProcessPreset] = {
    "fine": ProcessPreset(
        id="fine",
        label="Fine Detail (0.12 mm)",
        layer_height=0.12,
        profile_filename="0.12mm Fine @Creality Ender-3 V3 SE 0.4 nozzle.json",
        top_layers=5,
        bottom_layers=5,
    ),
    "optimal": ProcessPreset(
        id="optimal",
        label="Optimal Smooth (0.16 mm)",
        layer_height=0.16,
        profile_filename="0.16mm Optimal @Creality Ender-3 V3 SE 0.4 nozzle.json",
        top_layers=6,
        bottom_layers=4,
    ),
    "standard": ProcessPreset(
        id="standard",
        label="Standard (0.20 mm)",
        layer_height=0.20,
        profile_filename="0.20mm Standard @Creality Ender-3 V3 SE 0.4 nozzle.json",
        top_layers=4,
        bottom_layers=4,
    ),
    "draft": ProcessPreset(
        id="draft",
        label="Draft Fast (0.28 mm)",
        layer_height=0.28,
        profile_filename="0.20mm Standard @Creality Ender-3 V3 SE 0.4 nozzle.json",
        top_layers=3,
        bottom_layers=3,
    ),
}

MATERIAL_PROFILES: Dict[str, Dict[str, Any]] = {
    "PLA": {
        "id": "PLA",
        "name": "PLA",
        "fullName": "Hyper PLA / Polylactic Acid",
        "profileFilename": "Hyper PLA @Creality Ender-3 V3 SE 0.4 nozzle.json",
        "fallbackDensityGcm3": 1.24,
        "notes": "Clean edges, minimal warp, rigid fit-checks and enclosures.",
    },
    "PETG": {
        "id": "PETG",
        "name": "PETG",
        "fullName": "Generic PETG",
        "profileFilename": "Generic PETG @Creality Ender-3 V3 SE 0.4 nozzle.json",
        "fallbackDensityGcm3": 1.27,
        "notes": "Tough mechanical housings and higher thermal/moisture resistance.",
    },
    "TPU": {
        "id": "TPU",
        "name": "TPU",
        "fullName": "Generic TPU (95A Flexible)",
        "profileFilename": "Generic TPU @Creality Ender-3 V3 SE 0.4 nozzle.json",
        "fallbackDensityGcm3": 1.24,
        "notes": "Flexible elastomer for vibration damping, grips, and gaskets.",
    },
}

ALLOWED_INFILL_PATTERNS = {
    "gyroid": "Gyroid",
    "grid": "Grid",
    "zig-zag": "Zig-Zag",
    "rectilinear": "Rectilinear",
    "cubic": "Cubic",
    "triangles": "Triangles",
    "honeycomb": "Honeycomb",
}

MACHINE_PROFILE_FILENAME = "Creality Ender-3 V3 SE 0.4 nozzle.json"


def ensure_directories() -> None:
    for d in (DATA_DIR, UPLOADS_DIR, JOBS_DIR, ORDERS_DIR, CONFIG_DIR):
        d.mkdir(parents=True, exist_ok=True)


def get_hmac_secret() -> bytes:
    env_secret = os.environ.get("V2P_QUOTE_HMAC_SECRET")
    if env_secret:
        return env_secret.encode("utf-8")
    ensure_directories()
    if HMAC_SECRET_PATH.exists():
        return HMAC_SECRET_PATH.read_text(encoding="utf-8").strip().encode("utf-8")
    generated = secrets.token_hex(32)
    HMAC_SECRET_PATH.write_text(generated, encoding="utf-8")
    return generated.encode("utf-8")


def resolve_creality_paths(material_id: str, quality_id: str) -> Dict[str, Any]:
    if not CREALITY_PRINT_EXE or not CREALITY_PROFILES_DIR:
        raise RuntimeError(
            "Creality Print executable or system profiles folder was not found on this machine."
        )
    quality = QUALITY_PRESETS.get(quality_id) or QUALITY_PRESETS["standard"]
    material = MATERIAL_PROFILES.get(material_id) or MATERIAL_PROFILES["PLA"]

    machine_path = CREALITY_PROFILES_DIR / "machine" / MACHINE_PROFILE_FILENAME
    process_path = CREALITY_PROFILES_DIR / "process" / quality.profile_filename
    filament_path = CREALITY_PROFILES_DIR / "filament" / material["profileFilename"]

    for p in (machine_path, process_path, filament_path):
        if not p.exists():
            raise RuntimeError(f"Required Creality Print profile missing: {p}")

    return {
        "exe": CREALITY_PRINT_EXE,
        "crealityVersion": CREALITY_PRINT_EXE.parent.name,
        "machinePath": machine_path,
        "processPath": process_path,
        "filamentPath": filament_path,
        "quality": quality,
        "material": material,
    }


_FIRESTORE_PRICING_CACHE: Dict[str, Any] = {"data": None, "fetchedAt": 0.0}
_FIRESTORE_CACHE_TTL_SEC = 5.0


def _decode_firestore_value(raw_val: Any) -> Any:
    if not isinstance(raw_val, dict):
        return raw_val
    if "nullValue" in raw_val:
        return None
    if "booleanValue" in raw_val:
        return bool(raw_val["booleanValue"])
    if "integerValue" in raw_val:
        return int(raw_val["integerValue"])
    if "doubleValue" in raw_val:
        return float(raw_val["doubleValue"])
    if "stringValue" in raw_val:
        return str(raw_val["stringValue"])
    if "timestampValue" in raw_val:
        return str(raw_val["timestampValue"])
    if "arrayValue" in raw_val:
        values = raw_val["arrayValue"].get("values") or []
        return [_decode_firestore_value(v) for v in values]
    if "mapValue" in raw_val:
        fields = raw_val["mapValue"].get("fields") or {}
        return {k: _decode_firestore_value(v) for k, v in fields.items()}
    return None


def _fetch_firestore_pricing_config() -> Optional[Dict[str, Any]]:
    now = time.time()
    cached = _FIRESTORE_PRICING_CACHE.get("data")
    if cached is not None and (now - _FIRESTORE_PRICING_CACHE.get("fetchedAt", 0.0)) < _FIRESTORE_CACHE_TTL_SEC:
        return cached

    url = (
        f"https://firestore.googleapis.com/v1/projects/{FIREBASE_PROJECT_ID}"
        "/databases/(default)/documents/config/pricing"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Vision2Print-Backend/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=4) as resp:
            doc_json = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError):
        return cached

    fields = doc_json.get("fields")
    if not isinstance(fields, dict):
        return cached

    decoded = {k: _decode_firestore_value(v) for k, v in fields.items()}
    normalized = {
        "currency": decoded.get("currency") or "INR",
        "machineHourlyRateInr": decoded.get("machineHourlyRateInr"),
        "machineHourlyRateByMaterialInr": decoded.get("machineHourlyRateByMaterialInr") or {},
        "materialCostPerGramInr": decoded.get("materialCostPerGramInr") or {},
        "otherCharges": decoded.get("otherCharges") or [],
        "notes": decoded.get("notes") or "",
    }
    _FIRESTORE_PRICING_CACHE["data"] = normalized
    _FIRESTORE_PRICING_CACHE["fetchedAt"] = now
    return normalized


def _with_config_hash(parsed: Dict[str, Any]) -> Dict[str, Any]:
    canonical = json.dumps(
        {
            "currency": parsed.get("currency") or "INR",
            "machineHourlyRateInr": parsed.get("machineHourlyRateInr"),
            "machineHourlyRateByMaterialInr": parsed.get("machineHourlyRateByMaterialInr") or {},
            "materialCostPerGramInr": parsed.get("materialCostPerGramInr") or {},
            "otherCharges": parsed.get("otherCharges") or [],
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    out = dict(parsed)
    out["configHash"] = hashlib.sha256(canonical).hexdigest()[:16]
    return out


def load_pricing_config() -> Dict[str, Any]:
    """Reads live Firestore config/pricing (outside test mode) with local server/config/pricing.json fallback."""
    local_parsed: Dict[str, Any]
    if PRICING_CONFIG_PATH.exists():
        raw_bytes = PRICING_CONFIG_PATH.read_bytes()
        local_parsed = json.loads(raw_bytes.decode("utf-8"))
    else:
        local_parsed = {
            "currency": "INR",
            "machineHourlyRateInr": None,
            "machineHourlyRateByMaterialInr": {"PLA": None, "PETG": None, "TPU": None},
            "materialCostPerGramInr": {"PLA": None, "PETG": None, "TPU": None},
            "otherCharges": [],
        }

    # Preserve deterministic local file testing under V2P_TEST_MODE=1 or explicit local-only override
    if os.environ.get("V2P_TEST_MODE") == "1" or os.environ.get("V2P_LOCAL_PRICING_ONLY") == "1":
        return _with_config_hash(local_parsed)

    remote_parsed = _fetch_firestore_pricing_config()
    if remote_parsed is not None:
        return _with_config_hash(remote_parsed)

    return _with_config_hash(local_parsed)
