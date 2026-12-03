import logging
import time
from uuid import uuid4

from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("muluthangeya.http")


class RequestContextMiddleware:
    """Pure ASGI middleware that attaches X-Request-ID and logs request timing."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = _extract_header(scope, b"x-request-id") or uuid4().hex[:12]
        start_time = time.perf_counter()
        status_code = 500

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
                headers = list(message.get("headers", []))
                existing_names = {name.lower() for name, _ in headers}
                default_headers = (
                    (b"x-request-id", request_id.encode("ascii")),
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"SAMEORIGIN"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    (b"permissions-policy", b"camera=(), geolocation=(), microphone=(self)"),
                )
                for header_name, header_value in default_headers:
                    if header_name not in existing_names:
                        headers.append((header_name, header_value))
                        existing_names.add(header_name)
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            duration_ms = (time.perf_counter() - start_time) * 1000.0
            logger.info(
                "%s %s status=%d duration_ms=%.1f request_id=%s",
                scope.get("method", "-"),
                scope.get("path", "-"),
                status_code,
                duration_ms,
                request_id,
            )


def _extract_header(scope: Scope, target_name: bytes) -> str | None:
    for header_name, header_value in scope.get("headers", ()):
        if header_name.lower() == target_name:
            decoded = header_value.decode("latin-1").strip()
            if decoded:
                return decoded
    return None
