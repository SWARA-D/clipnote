"""
app/workers/progress.py
──────────────────────────────────────────────────────────────────────────────
Progress reporting via Redis.

Each task writes a lightweight JSON blob to a Redis key:
    progress:{task_id}   →  {"pct": 42, "step": "generating proxy", "error": null}

TTL is 2 hours — long enough for the frontend to poll, short enough to not
accumulate stale keys forever.

The FastAPI endpoint GET /api/v1/tasks/{task_id}/progress reads from this
same key, so no additional DB round-trip is needed for polling.

Usage inside a Celery task:
    reporter = ProgressReporter(self.request.id, redis_client)
    reporter.update(10, "downloading from S3")
    ...
    reporter.update(50, "encoding proxy")
    ...
    reporter.done()
"""

from __future__ import annotations

import json
from typing import Optional

import redis

from app.core.config import get_settings

settings = get_settings()

_PROGRESS_TTL = 7_200   # 2 hours in seconds
_KEY_PREFIX   = "progress:"


def _make_key(task_id: str) -> str:
    return f"{_KEY_PREFIX}{task_id}"


class ProgressReporter:
    """
    Write task progress to Redis. Instantiated once per task invocation.

    All writes are fire-and-forget (`ignore_errors=True`) — a Redis blip
    must never kill a media task.
    """

    def __init__(self, task_id: str, client: redis.Redis) -> None:
        self.task_id  = task_id
        self._client  = client
        self._key     = _make_key(task_id)

    def update(self, pct: int, step: str) -> None:
        """Write current progress. `pct` should be 0–100."""
        pct = max(0, min(100, pct))
        payload = json.dumps({"pct": pct, "step": step, "error": None})
        try:
            self._client.set(self._key, payload, ex=_PROGRESS_TTL)
        except Exception:
            pass  # never let Redis errors surface into the task

    def done(self) -> None:
        """Mark 100% complete."""
        self.update(100, "done")

    def fail(self, message: str) -> None:
        """Mark failed with an error message."""
        payload = json.dumps({"pct": -1, "step": "failed", "error": message[:500]})
        try:
            self._client.set(self._key, payload, ex=_PROGRESS_TTL)
        except Exception:
            pass


# ── Module-level Redis client (lazy singleton) ────────────────────────────────
_redis_client: Optional[redis.Redis] = None


def get_redis() -> redis.Redis:
    global _redis_client
    if _redis_client is None:
        _redis_client = redis.from_url(
            settings.celery_broker_url,
            decode_responses=True,
            socket_connect_timeout=3,
            socket_timeout=3,
        )
    return _redis_client


def make_reporter(task_id: str) -> ProgressReporter:
    return ProgressReporter(task_id, get_redis())


# ── FastAPI-side helper ───────────────────────────────────────────────────────
def get_progress(task_id: str) -> dict:
    """
    Called from FastAPI to read progress without importing Celery internals.
    Returns {"pct": int, "step": str, "error": str|None}
    or {"pct": 0, "step": "pending", "error": None} if not found.
    """
    try:
        raw = get_redis().get(_make_key(task_id))
        if raw:
            return json.loads(raw)
    except Exception:
        pass
    return {"pct": 0, "step": "pending", "error": None}
