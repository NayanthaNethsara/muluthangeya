import json
import math
import threading
import time
from collections import deque

from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import Settings
from app.services.auth_service import AuthService

MAX_TRACKED_BUCKETS = 2000


def _extract_header(scope: Scope, target_name: bytes) -> str | None:
    for header_name, header_value in scope.get("headers", ()):
        if header_name.lower() == target_name:
            decoded = header_value.decode("latin-1").strip()
            if decoded:
                return decoded
    return None


def _extract_client_ip(scope: Scope) -> str:
    cf_ip = _extract_header(scope, b"cf-connecting-ip")
    if cf_ip:
        return cf_ip
    forwarded_for = _extract_header(scope, b"x-forwarded-for")
    if forwarded_for:
        first_hop = forwarded_for.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    client = scope.get("client")
    if isinstance(client, tuple) and client:
        return str(client[0])
    return "unknown"


async def _send_json_error(
    send: Send,
    status_code: int,
    detail: str,
    retry_after_seconds: int | None = None,
) -> None:
    body = json.dumps({"detail": detail}).encode("utf-8")
    headers: list[tuple[bytes, bytes]] = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode("ascii")),
    ]
    if retry_after_seconds is not None:
        headers.append(
            (b"retry-after", str(max(1, retry_after_seconds)).encode("ascii"))
        )
    await send(
        {
            "type": "http.response.start",
            "status": status_code,
            "headers": headers,
        }
    )
    await send({"type": "http.response.body", "body": body})


class SecurityAndRateLimitMiddleware:
    """Enforces optional full-site login lockdown and sliding-window rate limits."""

    def __init__(
        self,
        app: ASGIApp,
        settings: Settings,
        auth_service: AuthService,
    ) -> None:
        self.app = app
        self._settings = settings
        self._auth_service = auth_service
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def _consume_token(
        self,
        key: str,
        limit: int,
        window_seconds: int,
    ) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            if len(self._buckets) > MAX_TRACKED_BUCKETS:
                self._prune_stale_buckets(now)
            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, math.ceil(bucket[0] + window_seconds - now))
                return False, retry_after
            bucket.append(now)
            return True, 0

    def _prune_stale_buckets(self, now: float) -> None:
        stale_cutoff = now - 86400
        stale_keys = [
            key
            for key, timestamps in self._buckets.items()
            if not timestamps or timestamps[-1] <= stale_cutoff
        ]
        for key in stale_keys:
            del self._buckets[key]
        while len(self._buckets) > MAX_TRACKED_BUCKETS:
            oldest_key = next(iter(self._buckets))
            del self._buckets[oldest_key]

    def _rule_checks_for_request(
        self,
        method: str,
        path: str,
        client_ip: str,
    ) -> list[tuple[str, int, int]]:
        checks: list[tuple[str, int, int]] = []
        if method == "POST" and path == "/auth/login":
            checks.append(
                (f"login:{client_ip}", self._settings.rate_limit_login_per_15m, 900)
            )
        elif method == "POST" and path == "/jobs":
            checks.append(
                (f"jobs:{client_ip}", self._settings.rate_limit_jobs_per_hour, 3600)
            )
            checks.append(
                ("global:jobs", self._settings.rate_limit_jobs_daily_global, 86400)
            )
        elif method == "POST" and path == "/ask":
            checks.append(
                (f"ask:{client_ip}", self._settings.rate_limit_ask_per_hour, 3600)
            )
            checks.append(
                ("global:ask", self._settings.rate_limit_ask_daily_global, 86400)
            )
        elif method == "POST" and path.startswith("/recipes/") and path.endswith("/reset"):
            checks.append((f"reset:{client_ip}", 15, 3600))
        elif method == "GET" and path.startswith("/recipes/"):
            checks.append(
                (f"read:{client_ip}", self._settings.rate_limit_read_per_min, 60)
            )
        return checks

    def _is_authenticated_request(self, scope: Scope) -> bool:
        auth_header = _extract_header(scope, b"authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return False
        token = auth_header[len("Bearer ") :].strip()
        return self._auth_service.verify_token(token) is not None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = str(scope.get("method", "GET")).upper()
        if method == "OPTIONS":
            await self.app(scope, receive, send)
            return

        path = str(scope.get("path", "/"))

        if self._settings.require_auth_for_public_routes and (
            path == "/ask" or path.startswith("/recipes/")
        ):
            if not self._is_authenticated_request(scope):
                await _send_json_error(send, 401, "Authentication required.")
                return

        if self._settings.rate_limit_enabled:
            client_ip = _extract_client_ip(scope)
            for key, limit, window_seconds in self._rule_checks_for_request(
                method, path, client_ip
            ):
                allowed, retry_after = self._consume_token(key, limit, window_seconds)
                if not allowed:
                    await _send_json_error(
                        send,
                        429,
                        "Too many requests. Please wait before trying again.",
                        retry_after_seconds=retry_after,
                    )
                    return

        await self.app(scope, receive, send)
