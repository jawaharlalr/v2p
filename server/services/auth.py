"""Firebase ID token verification using Google's official RS256 public X.509 certificates."""

from __future__ import annotations

import base64
import json
import os
import re
import time
import urllib.request
from typing import Any, Dict, Optional

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding

from server.config.settings import FIREBASE_PROJECT_ID

_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/"
    "securetoken@system.gserviceaccount.com"
)
_CERT_CACHE: Dict[str, Any] = {"certs": {}, "expiresAt": 0}


def _b64url_decode(segment: str) -> bytes:
    rem = len(segment) % 4
    if rem:
        segment += "=" * (4 - rem)
    return base64.urlsafe_b64decode(segment.encode("ascii"))


def _get_google_public_certs() -> Dict[str, Any]:
    now = int(time.time())
    if _CERT_CACHE["certs"] and now < _CERT_CACHE["expiresAt"]:
        return _CERT_CACHE["certs"]

    req = urllib.request.Request(_CERTS_URL, headers={"User-Agent": "Vision2Print-Backend/1.0"})
    with urllib.request.urlopen(req, timeout=8) as resp:
        raw_json = resp.read().decode("utf-8")
        cache_ctrl = resp.headers.get("Cache-Control", "")
        m = re.search(r"max-age=(\d+)", cache_ctrl)
        ttl = int(m.group(1)) if m else 300
        pem_map = json.loads(raw_json)
        parsed = {
            kid: x509.load_pem_x509_certificate(pem.encode("utf-8")).public_key()
            for kid, pem in pem_map.items()
        }
        _CERT_CACHE["certs"] = parsed
        _CERT_CACHE["expiresAt"] = now + max(60, ttl)
        return parsed


def verify_firebase_id_token(auth_header: Optional[str], required: bool = False) -> Optional[Dict[str, Any]]:
    """
    Verifies Firebase Auth Bearer JWT signature + issuer + audience + expiration.
    In explicit test mode (V2P_TEST_MODE=1) with 'Bearer TEST_USER:<uid>' test tokens can be simulated cleanly inside pytest.
    """
    if not auth_header:
        if required:
            raise PermissionError("Authentication required: missing Bearer ID token.")
        return None

    parts = auth_header.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        if required:
            raise PermissionError("Invalid Authorization header format.")
        return None

    token = parts[1].strip()
    if os.environ.get("V2P_TEST_MODE") == "1" and token.startswith("TEST_USER:"):
        uid = token.split(":", 1)[1].strip() or "test-uid-1"
        return {
            "uid": uid,
            "email": f"{uid}@test.local",
            "name": "Test Customer",
            "claims": {"admin": uid == "admin-test" or uid == "C5dnFetYnndmfzvc2RCB8rgL4jm1"},
        }

    segments = token.split(".")
    if len(segments) != 3:
        raise PermissionError("Malformed Firebase ID token.")

    header_b64, payload_b64, sig_b64 = segments
    header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
    claims = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    signature = _b64url_decode(sig_b64)

    if header.get("alg") != "RS256":
        raise PermissionError("Unsupported Firebase token signing algorithm.")
    kid = header.get("kid")
    if not kid:
        raise PermissionError("Missing key identifier in Firebase token.")

    certs = _get_google_public_certs()
    pub_key = certs.get(kid)
    if not pub_key:
        _CERT_CACHE["expiresAt"] = 0
        certs = _get_google_public_certs()
        pub_key = certs.get(kid)
    if not pub_key:
        raise PermissionError("Firebase public certificate not found for token kid.")

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    try:
        pub_key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature as exc:
        raise PermissionError("Invalid Firebase ID token signature.") from exc

    now = int(time.time())
    expected_iss = f"https://securetoken.google.com/{FIREBASE_PROJECT_ID}"
    if claims.get("aud") != FIREBASE_PROJECT_ID:
        raise PermissionError("Token audience does not match Firebase project.")
    if claims.get("iss") != expected_iss:
        raise PermissionError("Token issuer does not match Firebase project.")
    if int(claims.get("exp", 0)) <= now:
        raise PermissionError("Firebase ID token has expired.")
    if int(claims.get("iat", now + 999)) > now + 300:
        raise PermissionError("Firebase ID token issued-at time is in the future.")

    uid = claims.get("sub") or claims.get("user_id")
    if not uid or not isinstance(uid, str):
        raise PermissionError("Firebase token missing subject user ID.")

    return {
        "uid": uid,
        "email": claims.get("email", ""),
        "name": claims.get("name", ""),
        "claims": claims,
    }
