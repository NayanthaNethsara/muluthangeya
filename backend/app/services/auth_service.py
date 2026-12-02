import base64
import hashlib
import hmac
import json
import secrets
import time

from app.core.config import Settings
from app.core.exceptions import UnauthorizedError
from app.schemas import LoginResponse


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(f"{encoded}{padding}".encode("ascii"))


class AuthService:
    """Stateless HMAC-SHA256 authentication service for the Sender Studio."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def verify_credentials(self, username: str, password: str) -> bool:
        username_ok = secrets.compare_digest(
            username.strip(),
            self._settings.auth_username,
        )
        password_ok = secrets.compare_digest(password, self._settings.auth_password)
        return username_ok and password_ok

    def _sign_payload(self, payload_segment: str) -> str:
        digest = hmac.new(
            self._settings.auth_secret.encode("utf-8"),
            payload_segment.encode("ascii"),
            hashlib.sha256,
        ).digest()
        return _b64url_encode(digest)

    def issue_token(self, username: str) -> str:
        payload = {
            "sub": username,
            "exp": int(time.time()) + self._settings.auth_token_ttl_seconds,
        }
        payload_segment = _b64url_encode(
            json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        )
        signature_segment = self._sign_payload(payload_segment)
        return f"{payload_segment}.{signature_segment}"

    def verify_token(self, token: str) -> str | None:
        if "." not in token:
            return None
        payload_segment, signature_segment = token.split(".", 1)
        expected_signature = self._sign_payload(payload_segment)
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

    def authenticate(self, username: str, password: str) -> LoginResponse:
        if not self.verify_credentials(username, password):
            raise UnauthorizedError("Invalid username or password.")
        cleaned_username = username.strip()
        return LoginResponse(
            access_token=self.issue_token(cleaned_username),
            username=cleaned_username,
        )

    def require_username(self, authorization_header: str | None) -> str:
        if not authorization_header or not authorization_header.startswith("Bearer "):
            raise UnauthorizedError("Authentication required.")
        token = authorization_header[len("Bearer ") :].strip()
        username = self.verify_token(token)
        if not username:
            raise UnauthorizedError("Invalid or expired session.")
        return username
