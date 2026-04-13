"""
app/middleware/logging.py
--------------------------
Structured request/response logging middleware.
Logs method, path, status code, and duration on every request.
"""
from __future__ import annotations

import time
import uuid

import structlog
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

logger = structlog.get_logger()


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        request_id = str(uuid.uuid4())[:8]
        start = time.perf_counter()

        log = logger.bind(
            request_id=request_id,
            method=request.method,
            path=request.url.path,
        )
        log.info("request.started")

        try:
            response = await call_next(request)
        except Exception as exc:
            log.error("request.unhandled_error", error=str(exc))
            raise

        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        log.info(
            "request.completed",
            status_code=response.status_code,
            duration_ms=duration_ms,
        )

        response.headers["X-Request-ID"] = request_id
        return response
