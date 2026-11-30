"""A bounded per-client limiter for the supported single-process prototype."""
from collections import deque
from ipaddress import ip_address
import time

from fastapi import Request
from app.config import Settings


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
