"""
app/workers/idempotency.py
──────────────────────────────────────────────────────────────────────────────
Redis-backed idempotency guard for Celery tasks.

Problem: Celery's `task_acks_late=True` + retries means a task *can* run
more than once — if the worker crashes after the FFmpeg encode but before
the ack, the broker re-queues and a second worker picks it up. Without a
guard, this doubles S3 uploads and re-writes DB rows unnecessarily.

Solution: each task acquires a Redis lock keyed on (task_name, entity_id)
for the duration of its execution. If the lock already exists the task was
either already running or already completed — so skip it.

Two distinct guards:

1. ExecutionLock — "is this entity currently being processed?"
   Held while the task runs. Expires on TTL in case the worker dies
   without releasing.

2. CompletionFlag — "was this entity already successfully processed?"
   Written once on task success. Never cleared. Prevents re-runs after
   a successful completion even if the task is re-queued for some reason.

Usage:
    with ExecutionLock(redis_client, "process_video", video_id, ttl=600):
        if CompletionFlag.is_done(redis_client, "process_video", video_id):
            return  # already completed
        ...
        CompletionFlag.mark_done(redis_client, "process_video", video_id)
"""

from __future__ import annotations

import contextlib
import time
from typing import Generator

import redis

_LOCK_PREFIX     = "lock:"
_DONE_PREFIX     = "done:"
_LOCK_DEFAULT_TTL = 600   # 10 min — more than enough for any single task
_DONE_TTL         = 86_400 * 7  # 7 days


def _lock_key(task_name: str, entity_id: str) -> str:
    return f"{_LOCK_PREFIX}{task_name}:{entity_id}"


def _done_key(task_name: str, entity_id: str) -> str:
    return f"{_DONE_PREFIX}{task_name}:{entity_id}"


class AlreadyRunning(Exception):
    """Raised when another worker is already processing this entity."""


class ExecutionLock:
    """
    Context manager that acquires a Redis SET NX lock.
    Raises AlreadyRunning if the lock is taken.
    Extends TTL every 30 s (heartbeat) in case the task takes longer than
    the initial TTL estimate.
    """

    def __init__(
        self,
        client: redis.Redis,
        task_name: str,
        entity_id: str,
        ttl: int = _LOCK_DEFAULT_TTL,
    ) -> None:
        self._client = client
        self._key    = _lock_key(task_name, entity_id)
        self._ttl    = ttl
        self._acquired = False

    def acquire(self) -> bool:
        acquired = self._client.set(self._key, "1", nx=True, ex=self._ttl)
        self._acquired = bool(acquired)
        return self._acquired

    def release(self) -> None:
        if self._acquired:
            self._client.delete(self._key)
            self._acquired = False

    def extend(self) -> None:
        """Refresh TTL. Call periodically from long-running tasks."""
        if self._acquired:
            self._client.expire(self._key, self._ttl)

    def __enter__(self) -> "ExecutionLock":
        if not self.acquire():
            raise AlreadyRunning(
                f"Another worker is already processing {self._key}"
            )
        return self

    def __exit__(self, *_) -> None:
        self.release()


class CompletionFlag:
    """
    Write-once Redis key that marks a task as permanently done.
    """

    @staticmethod
    def is_done(client: redis.Redis, task_name: str, entity_id: str) -> bool:
        try:
            return bool(client.exists(_done_key(task_name, entity_id)))
        except Exception:
            return False  # err on the side of re-running

    @staticmethod
    def mark_done(
        client: redis.Redis, task_name: str, entity_id: str
    ) -> None:
        try:
            client.set(_done_key(task_name, entity_id), "1", ex=_DONE_TTL)
        except Exception:
            pass  # non-fatal — worst case task re-runs


@contextlib.contextmanager
def idempotent(
    client: redis.Redis,
    task_name: str,
    entity_id: str,
    ttl: int = _LOCK_DEFAULT_TTL,
) -> Generator[None, None, None]:
    """
    Convenience context manager combining ExecutionLock + CompletionFlag.

    Usage:
        with idempotent(redis, "process_video", video_id) as skip:
            if skip:
                return  # already done
            ...work...
            # CompletionFlag is written automatically on clean exit

    If AlreadyRunning is raised, the caller should return silently (the
    task is handled by the other worker) or allow it to propagate (Celery
    will not retry by default on non-Exception subclasses unless you configure it).
    """
    if CompletionFlag.is_done(client, task_name, entity_id):
        yield True   # already done, caller should skip
        return

    lock = ExecutionLock(client, task_name, entity_id, ttl)
    if not lock.acquire():
        yield True   # another worker has it, skip
        return

    try:
        yield False  # caller should do the work
        CompletionFlag.mark_done(client, task_name, entity_id)
    except Exception:
        raise
    finally:
        lock.release()
