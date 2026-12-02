import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from fastapi import Header, HTTPException


def get_auth_username() -> str:
    return os.getenv("AUTH_USERNAME", "admin")


def get_auth_password() -> str:
    return os.getenv("AUTH_PASSWORD", "muluthangeya123")


def get_auth_secret() -> str:
    return os.getenv("AUTH_SECRET", "muluthangeya-demo-secret")


def get_auth_token_ttl_seconds() -> int:
    raw = os.getenv("AUTH_TOKEN_TTL_SECONDS", "86400")
    return int(raw) if raw.isdigit() and int(raw) > 0 else 86400


def verify_credentials(username: str, password: str) -> bool:
    username_ok = secrets.compare_digest(username.strip(), get_auth_username())
    password_ok = secrets.compare_digest(password, get_auth_password())
    return username_ok and password_ok


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(f"{encoded}{padding}".encode("ascii"))


def _sign_payload(payload_segment: str) -> str:
    digest = hmac.new(
        get_auth_secret().encode("utf-8"),
        payload_segment.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return _b64url_encode(digest)


def issue_auth_token(username: str) -> str:
    payload = {
        "sub": username,
        "exp": int(time.time()) + get_auth_token_ttl_seconds(),
    }
    payload_segment = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    )
    signature_segment = _sign_payload(payload_segment)
    return f"{payload_segment}.{signature_segment}"


def verify_auth_token(token: str) -> str | None:
    if "." not in token:
        return None
    payload_segment, signature_segment = token.split(".", 1)
    expected_signature = _sign_payload(payload_segment)
    if not hmac.compare_digest(signature_segment, expected_signature):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_segment).decode("utf-8"))
    except Exception:
        return None
    exp = payload.get("exp")
    sub = payload.get("sub")
    if not isinstance(exp, int) or exp <= int(time.time()):
        return None
    return sub if isinstance(sub, str) and sub else None


def require_sender_auth(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    token = authorization[len("Bearer ") :].strip()
    username = verify_auth_token(token)
    if not username:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")
    return username
