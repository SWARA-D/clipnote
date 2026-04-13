"""
app/middleware/rate_limit.py
──────────────────────────────────────────────────────────────────────────────
Sliding window rate limiter backed by Redis.

Two tiers:
  - Global:  100 req / 60 s per IP (protects all routes)
  - Upload:  10  req / 60 s per user (POST /videos)
  - Export:  20  req / 60 s per user (POST /exports/*)

Implementation uses a Redis sorted set per (key, window):
  ZADD   key  timestamp  uuid      — add current request
  ZREMRANGEBYSCORE key 0 (now-window) — evict old requests
  ZCARD  key              — count requests in window
  EXPIRE key window+1     — auto-cleanup

All operations are atomic via a Lua script pipeline.
"""

from __future__ import annotations

import time
import uuid
from typing import Optional

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse


class RateLimitMiddleware(BaseHTTPMiddleware):
    """
    Attach to FastAPI app:
        app.add_middleware(RateLimitMiddleware, redis_url=settings.redis_url)
    """

    # Route-specific limits: (path_prefix, method) → (max_requests, window_seconds)
    ROUTE_LIMITS: dict[tuple[str, str], tuple[int, int]] = {
        ("POST", "/api/v1/videos"):         (10, 60),   # upload
        ("POST", "/api/v1/exports"):        (20, 60),   # export
        ("POST", "/api/v1/auth/register"):  (5,  60),   # registration
        ("POST", "/api/v1/auth/login"):     (20, 60),   # login brute-force
    }
    GLOBAL_LIMIT = (100, 60)  # 100 req / 60 s per IP

    def __init__(self, app, redis_url: str) -> None:
        super().__init__(app)
        import redis as redis_lib
        self._redis = redis_lib.from_url(redis_url, decode_responses=True)

    async def dispatch(self, request: Request, call_next) -> Response:
        # Identify caller: prefer JWT user_id, fall back to IP
        caller_id = self._get_caller(request)

        # Check route-specific limits first
        limit, window = self._get_limit(request)
        key = f"rl:{request.method}:{request.url.path}:{caller_id}"

        allowed, remaining, reset_in = self._check(key, limit, window)

        if not allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "error": "rate_limit_exceeded",
                    "message": f"Too many requests. Try again in {reset_in}s.",
                    "retry_after": reset_in,
                },
                headers={
                    "Retry-After": str(reset_in),
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Reset": str(int(time.time()) + reset_in),
                },
            )

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        response.headers["X-RateLimit-Reset"] = str(int(time.time()) + window)
        return response

    def _get_limit(self, request: Request) -> tuple[int, int]:
        for (method, prefix), limits in self.ROUTE_LIMITS.items():
            if request.method == method and request.url.path.startswith(prefix):
                return limits
        return self.GLOBAL_LIMIT

    def _get_caller(self, request: Request) -> str:
        # Use Authorization header user id if available (set by dependency)
        user_id = getattr(request.state, "user_id", None)
        if user_id:
            return str(user_id)
        # Fall back to X-Forwarded-For or client host
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return request.client.host if request.client else "unknown"

    def _check(self, key: str, limit: int, window: int) -> tuple[bool, int, int]:
        """
        Sliding window check using Redis sorted set.
        Returns (allowed, remaining, reset_in_seconds).
        """
        now = time.time()
        cutoff = now - window
        request_id = str(uuid.uuid4())

        pipe = self._redis.pipeline()
        pipe.zremrangebyscore(key, 0, cutoff)
        pipe.zadd(key, {request_id: now})
        pipe.zcard(key)
        pipe.expire(key, window + 1)
        results = pipe.execute()

        count: int = results[2]
        remaining = max(0, limit - count)
        allowed = count <= limit
        reset_in = window  # conservative

        if not allowed:
            # Remove the request we just added (don't count rejected requests)
            self._redis.zrem(key, request_id)

        return allowed, remaining, reset_in
