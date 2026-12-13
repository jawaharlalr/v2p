"""Server-side pricing calculation (strictly Material + Machine) and HMAC quotation signing."""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from server.config.settings import get_hmac_secret, load_pricing_config


def _is_valid_rate(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0


def resolve_machine_hourly_rate(cfg: Dict[str, Any], material_id: str) -> Any:
    """Resolves per-material machine hourly rate with fallback to legacy scalar machineHourlyRateInr."""
    by_material = cfg.get("machineHourlyRateByMaterialInr")
    if isinstance(by_material, dict):
        has_explicit_key = material_id in by_material
        explicit_val = by_material.get(material_id)
        if _is_valid_rate(explicit_val):
            return explicit_val
        has_any_per_material = any(_is_valid_rate(v) for v in by_material.values())
        if has_any_per_material and has_explicit_key:
            return None
    fallback = cfg.get("machineHourlyRateInr")
    return fallback if _is_valid_rate(fallback) else None


def _round_inr_whole(value: float) -> float:
    """Rounds INR line amounts half-up to whole rupees without trailing decimals."""
    return float(
        Decimal(str(round(float(value), 6))).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    )


def _normalize_other_charges(raw_charges: Any) -> List[Dict[str, Any]]:
    if not isinstance(raw_charges, list):
        return []
    normalized: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_charges):
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or "").strip()
        amount = item.get("amountInr")
        active = item.get("active", True) is not False
        if not title or not active or not _is_valid_rate(amount):
            continue
        normalized.append(
            {
                "id": str(item.get("id") or f"charge-{idx + 1}").strip(),
                "title": title,
                "amountInr": round(float(amount), 2),
                "active": True,
            }
        )
    return normalized


def format_duration_hms(seconds: float) -> str:
    secs = max(0, int(round(seconds)))
    h = secs // 3600
    m = (secs % 3600) // 60
    s = secs % 60
    if h > 0:
        return f"{h}h {m}m"
    if m > 0:
        return f"{m}m {s}s" if s > 0 else f"{m}m"
    return f"{s}s"


def calculate_server_pricing(
    material_id: str,
    total_filament_grams: float,
    estimated_print_time_seconds: float,
    quantity: int,
    override_rates: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Computes ONLY Material Cost + Machine Cost using configured backend rates.
    Returns pricingAvailable=False if rates are unconfigured (never guesses or adds hidden fees).
    """
    cfg = override_rates if override_rates is not None else load_pricing_config()
    hourly_rate = resolve_machine_hourly_rate(cfg, material_id)
    mat_rates = cfg.get("materialCostPerGramInr") or {}
    mat_rate = mat_rates.get(material_id)

    has_rates = _is_valid_rate(hourly_rate) and _is_valid_rate(mat_rate)
    qty = max(1, int(quantity))

    if not has_rates:
        return {
            "pricingAvailable": False,
            "currency": "INR",
            "pricingConfigHash": cfg.get("configHash", "unconfigured"),
            "unavailableReason": (
                f"Pricing rates are not configured yet for {material_id} / machine hourly rate. "
                "Displaying verified slicing metrics without a price quote."
            ),
            "materialCost": None,
            "machineCost": None,
            "otherCharges": [],
            "otherChargesTotal": None,
            "unitPrice": None,
            "totalPrice": None,
            "perUnitMaterialCost": None,
            "perUnitMachineCost": None,
            "appliedRatesNotice": "Rates configured privately on server; unavailable until set.",
        }

    active_other_charges = _normalize_other_charges(cfg.get("otherCharges"))

    # Perform all math at full floating precision; round ONLY final displayed prices
    hours = float(estimated_print_time_seconds) / 3600.0
    raw_material_cost = float(total_filament_grams) * float(mat_rate)
    raw_machine_cost = hours * float(hourly_rate)
    raw_other_charges = sum(float(c["amountInr"]) for c in active_other_charges)
    raw_total = raw_material_cost + raw_machine_cost + raw_other_charges

    material_cost_display = _round_inr_whole(raw_material_cost)
    machine_cost_display = _round_inr_whole(raw_machine_cost)
    other_charges_total_display = _round_inr_whole(raw_other_charges)
    total_price_display = float(
        material_cost_display + machine_cost_display + other_charges_total_display
    )
    unit_price_display = (
        total_price_display
        if qty == 1
        else _round_inr_whole(total_price_display / qty)
    )

    return {
        "pricingAvailable": True,
        "currency": "INR",
        "pricingConfigHash": cfg.get("configHash", "configured"),
        "unavailableReason": None,
        "materialCost": material_cost_display,
        "machineCost": machine_cost_display,
        "materialRatePerGramInr": round(float(mat_rate), 2),
        "machineHourlyRateInr": round(float(hourly_rate), 2),
        "otherCharges": active_other_charges,
        "otherChargesTotal": other_charges_total_display,
        "unitPrice": unit_price_display,
        "totalPrice": total_price_display,
        "perUnitMaterialCost": _round_inr_whole(material_cost_display / qty),
        "perUnitMachineCost": _round_inr_whole(machine_cost_display / qty),
        "rawPrecision": {
            "materialCost": raw_material_cost,
            "machineCost": raw_machine_cost,
            "otherChargesTotal": raw_other_charges,
            "totalPrice": raw_total,
        },
    }


def _canonicalize_for_signing(value: Any) -> Any:
    """Normalizes numbers so JSON/JS/Firestore round-trips (e.g. 30.0 -> 30) sign identically."""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        f = float(value)
        if math.isfinite(f) and f.is_integer():
            return int(f)
        return f
    if isinstance(value, dict):
        return {str(k): _canonicalize_for_signing(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_canonicalize_for_signing(v) for v in value]
    return value


def _sign_raw_payload(payload: Dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hmac.new(get_hmac_secret(), canonical, hashlib.sha256).hexdigest()


def _coerce_legacy_floats(payload: Dict[str, Any], *, coerce_slicing: bool = True) -> Dict[str, Any]:
    """Reconstructs legacy pre-canonicalization float types stripped by JS/Firestore JSON transit."""
    cloned = dict(payload)
    float_fields = ["materialCost", "machineCost", "otherChargesTotal", "unitPrice", "totalPrice"]
    if coerce_slicing:
        float_fields.extend(["estimatedPrintTimeSeconds", "totalFilamentGrams"])
    for key in float_fields:
        val = cloned.get(key)
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            cloned[key] = float(val)
    if isinstance(cloned.get("otherCharges"), list):
        rebuilt_charges = []
        for entry in cloned["otherCharges"]:
            if isinstance(entry, dict):
                e_copy = dict(entry)
                amt = e_copy.get("amountInr")
                if isinstance(amt, (int, float)) and not isinstance(amt, bool):
                    e_copy["amountInr"] = float(amt)
                rebuilt_charges.append(e_copy)
            else:
                rebuilt_charges.append(entry)
        cloned["otherCharges"] = rebuilt_charges
    return cloned


def sign_quotation_payload(payload: Dict[str, Any]) -> str:
    return _sign_raw_payload(_canonicalize_for_signing(payload))


def build_quotation_token(
    job_id: str,
    upload_id: str,
    original_sha256: str,
    cache_key: str,
    gcode_sha256: str,
    gcode_rel_path: str,
    material_id: str,
    quantity: int,
    required_plates: int,
    slice_result: Dict[str, Any],
    pricing_result: Dict[str, Any],
    can_print: bool,
) -> Optional[Dict[str, Any]]:
    """Generates server-signed tamper-proof token required for cart/checkout confirmation."""
    if not can_print or not pricing_result.get("pricingAvailable"):
        return None

    now = int(time.time())
    body = {
        "jobId": job_id,
        "uploadId": upload_id,
        "originalSha256": original_sha256,
        "cacheKey": cache_key,
        "gcodeSha256": gcode_sha256,
        "gcodeRelativePath": gcode_rel_path,
        "material": material_id,
        "quantity": int(quantity),
        "requiredPlates": int(required_plates),
        "pricingConfigHash": pricing_result["pricingConfigHash"],
        "estimatedPrintTimeSeconds": slice_result["estimatedPrintTimeSeconds"],
        "totalFilamentGrams": slice_result["totalFilamentGrams"],
        "materialCost": pricing_result["materialCost"],
        "machineCost": pricing_result["machineCost"],
        "otherCharges": pricing_result.get("otherCharges") or [],
        "otherChargesTotal": float(pricing_result.get("otherChargesTotal") or 0.0),
        "unitPrice": pricing_result["unitPrice"],
        "totalPrice": pricing_result["totalPrice"],
        "issuedAt": now,
        "expiresAt": now + 3600 * 12,
    }
    signature = sign_quotation_payload(body)
    return {"payload": body, "signature": signature}


def verify_quotation_token(token: Dict[str, Any], expected_material: str, expected_quantity: int) -> Dict[str, Any]:
    """Verifies HMAC signature, expiration, active backend pricing config hash, and quantity/material match."""
    if not isinstance(token, dict) or "payload" not in token or "signature" not in token:
        raise ValueError("Missing server-signed quotation token.")

    payload = token["payload"]
    provided_sig = str(token["signature"])
    candidate_sigs = (
        sign_quotation_payload(payload),
        _sign_raw_payload(payload),
        _sign_raw_payload(_coerce_legacy_floats(payload, coerce_slicing=True)),
        _sign_raw_payload(_coerce_legacy_floats(payload, coerce_slicing=False)),
    )
    if not any(hmac.compare_digest(provided_sig, sig) for sig in candidate_sigs):
        raise ValueError("Quotation signature verification failed (possible price or spec tampering).")

    now = int(time.time())
    if int(payload.get("expiresAt", 0)) < now:
        raise ValueError("Quotation has expired. Please re-slice the model for a fresh quotation.")

    live_cfg = load_pricing_config()
    if payload.get("pricingConfigHash") != live_cfg.get("configHash"):
        raise ValueError("Backend pricing configuration has changed since this quotation was generated. Please re-slice.")

    if payload.get("material") != expected_material:
        raise ValueError("Material mismatch against sliced quotation.")
    if int(payload.get("quantity", 0)) != int(expected_quantity):
        raise ValueError("Quantity mismatch against sliced quotation; re-slice required.")

    # Double-check live calculation matches signed token exact numbers
    live_pricing = calculate_server_pricing(
        material_id=expected_material,
        total_filament_grams=float(payload["totalFilamentGrams"]),
        estimated_print_time_seconds=float(payload["estimatedPrintTimeSeconds"]),
        quantity=int(expected_quantity),
        override_rates=live_cfg,
    )
    if not live_pricing.get("pricingAvailable"):
        raise ValueError("Pricing rates are not configured on the backend.")
    raw_live_total = round(float(live_pricing["rawPrecision"]["totalPrice"]), 2)
    if (
        float(live_pricing["totalPrice"]) != float(payload["totalPrice"])
        and raw_live_total != float(payload["totalPrice"])
    ):
        raise ValueError("Quotation price mismatch against backend rate table.")

    return payload
