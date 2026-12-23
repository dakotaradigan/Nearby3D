"""Bounded request handling for the supported single-process prototype."""
import asyncio
from collections import deque
from ipaddress import ip_address
import math
import time

from fastapi import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings


_RESPONSE_HEADERS = {
    b"content-security-policy": b"default-src 'self'; script-src 'self' 'sha256-wKRSYA+tCuy3rch5zJ6luavB97o5/s3VfK/3Mcu5b1U='; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    b"x-content-type-options": b"nosniff",
    b"referrer-policy": b"no-referrer",
    b"permissions-policy": b"geolocation=(self), camera=(), microphone=()",
}


class RequestBodyLimitMiddleware:
    """Read small POST bodies within a byte budget and one overall deadline.

    This runs before request parsing. At most ``max_bytes`` are retained; the
    first oversized chunk is rejected without reading the rest of the stream.
    The ASGI server still controls the size of each individual receive chunk.
    Apply the studio's cross-site and response-header policy at this boundary
    so disconnects can return directly, without a response-buffering wrapper.
    """

    def __init__(self, app: ASGIApp, max_bytes: int = 4096, timeout_seconds: float = 10):
        if not isinstance(max_bytes, int) or max_bytes < 1:
            raise ValueError("max_bytes must be a positive integer")
        if not math.isfinite(timeout_seconds) or timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be finite and positive")
        self.app = app
        self.max_bytes = max_bytes
        self.timeout_seconds = timeout_seconds

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_response(message: Message) -> None:
            if message["type"] == "http.response.start":
                policy = dict(_RESPONSE_HEADERS)
                if scope["path"].startswith("/api/"):
                    policy[b"cache-control"] = b"no-store"
                headers = [(name, value) for name, value in message.get("headers", [])
                           if name.lower() not in policy]
                message = {**message, "headers": [*headers, *policy.items()]}
            await send(message)

        if scope["method"] != "POST":
            await self.app(scope, receive, send_response)
            return

        async def reject(status: int, detail: str) -> None:
            response = JSONResponse({"detail": detail}, status_code=status,
                                    headers={"Cache-Control": "no-store"})
            await response(scope, receive, send_response)

        headers = [(name.lower(), value) for name, value in scope.get("headers", [])]
        if any(name == b"sec-fetch-site" and value == b"cross-site" for name, value in headers):
            await reject(403, "Use this site's place form.")
            return
        lengths = [value.strip(b" \t") for name, value in headers if name == b"content-length"]
        expected = None
        if lengths:
            if len(lengths) != 1 or not lengths[0].isdigit():
                await reject(400, "Invalid Content-Length.")
                return
            if any(name == b"transfer-encoding" for name, _ in headers):
                await reject(400, "Conflicting request framing.")
                return
            # Bound integer conversion even if an invalid client supplies an
            # extremely long decimal header. Leading zeroes remain harmless.
            normalized = lengths[0].lstrip(b"0") or b"0"
            if len(normalized) > len(str(self.max_bytes)) or int(normalized) > self.max_bytes:
                await reject(413, "Request too large.")
                return
            expected = int(normalized)

        chunks = []
        size = 0
        rejection = None
        try:
            async with asyncio.timeout(self.timeout_seconds):
                while True:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    if message["type"] != "http.request":
                        rejection = (400, "Invalid request body.")
                        break
                    chunk = message.get("body", b"")
                    size += len(chunk)
                    if size > self.max_bytes:
                        rejection = (413, "Request too large.")
                        break
                    if expected is not None and size > expected:
                        rejection = (400, "Request body does not match Content-Length.")
                        break
                    if chunk:
                        chunks.append(chunk)
                    if not message.get("more_body", False):
                        break
        except TimeoutError:
            rejection = (408, "Request body timed out.")

        # The deadline covers incoming data, not sending an error response.
        if rejection is not None:
            await reject(*rejection)
            return

        if expected is not None and size != expected:
            await reject(400, "Request body does not match Content-Length.")
            return

        body = b"".join(chunks)
        chunks.clear()
        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send_response)


def get_client_ip(request: Request, settings: Settings) -> str:
    peer = request.client.host if request.client else "unknown"
    if not settings.trust_proxy_headers:
        return peer
    value = request.headers.get(settings.client_ip_header, "")
    entries = value.split(",") if settings.client_ip_header == "x-forwarded-for" else [value]
    for entry in reversed(entries):
        if not entry.strip():
            continue
        try:
            return str(ip_address(entry.strip()))
        except ValueError:
            break
    return peer


class RateLimiter:
    def __init__(self):
        self.requests: dict[str, deque] = {}

    async def check_rate_limit(self, owner: str, limit: int) -> bool:
        now = time.monotonic()
        # Bound memory even when many clients exhaust their own buckets.
        for key in list(self.requests):
            bucket = self.requests[key]
            while bucket and bucket[0] <= now - 60:
                bucket.popleft()
            if not bucket:
                del self.requests[key]
        if owner not in self.requests and len(self.requests) >= 4096:
            return False
        bucket = self.requests.setdefault(owner, deque())
        if len(bucket) >= limit:
            return False
        bucket.append(now)
        return True
