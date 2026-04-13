"""
app/api/v1/jobs.py
──────────────────────────────────────────────────────────────────────────────
Job dispatch and status polling endpoints.

GET  /api/v1/tasks/{task_id}/progress  → live Redis progress (0–100%)
GET  /api/v1/tasks/{task_id}/status    → Celery AsyncResult state

These are polled by the frontend every 2 seconds while a job is running.
The progress endpoint is cheap (Redis GET); the status endpoint calls
the Celery result backend (also Redis).

Enqueue helpers (called from other routers):
    enqueue_process_video(video_id, user_id)
    enqueue_generate_clip(clip_id, user_id)
    enqueue_extract_frame(frame_id, video_id, timestamp, user_id)
    enqueue_export_frame(export_id, frame_id, annotation_id, user_id)
    enqueue_export_clip(export_id, clip_id, annotation_id, burn_in, user_id)
"""

from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.workers.tasks import (
    extract_frame_task,
    generate_clip_task,
    process_video_task,
    render_export_clip_task,
    render_export_frame_task,
)
from app.workers.progress import get_progress

router = APIRouter(prefix="/tasks", tags=["tasks"])


# ── Response models ───────────────────────────────────────────────────────────

class ProgressResponse(BaseModel):
    task_id: str
    pct: int
    step: str
    error: Optional[str] = None


class StatusResponse(BaseModel):
    task_id: str
    state: str          # PENDING | STARTED | SUCCESS | FAILURE | RETRY
    result: Optional[dict] = None


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/{task_id}/progress", response_model=ProgressResponse)
async def get_task_progress(task_id: str) -> ProgressResponse:
    """
    Fast polling endpoint (Redis GET, ~0.5 ms).
    Returns percentage + human-readable step description.
    pct = -1 means the task failed.
    """
    data = get_progress(task_id)
    return ProgressResponse(task_id=task_id, **data)


@router.get("/{task_id}/status", response_model=StatusResponse)
async def get_task_status(task_id: str) -> StatusResponse:
    """
    Celery result backend polling.
    Use this to confirm SUCCESS/FAILURE after progress hits 100%.
    """
    from celery.result import AsyncResult
    from app.workers.celery_app import celery_app

    result = AsyncResult(task_id, app=celery_app)
    payload: dict | None = None

    if result.state == "FAILURE":
        exc = result.result
        payload = {"error": str(exc) if exc else "Unknown error"}
    elif result.state == "SUCCESS":
        payload = result.result or {}

    return StatusResponse(task_id=task_id, state=result.state, result=payload)


# ── Enqueue helpers ───────────────────────────────────────────────────────────

def enqueue_process_video(video_id: str, user_id: str) -> str:
    """
    Enqueue video processing. Returns Celery task_id for polling.
    Called immediately after the upload endpoint stores the file to S3.
    """
    result = process_video_task.apply_async(
        args=[video_id, user_id],
        task_id=f"process_video_{video_id}",  # stable id → idempotent re-submit
    )
    return result.id


def enqueue_generate_clip(clip_id: str, user_id: str) -> str:
    result = generate_clip_task.apply_async(
        args=[clip_id, user_id],
        task_id=f"generate_clip_{clip_id}",
    )
    return result.id


def enqueue_extract_frame(
    frame_id: str, video_id: str, timestamp: float, user_id: str,
    accurate: bool = False,
) -> str:
    result = extract_frame_task.apply_async(
        args=[frame_id, video_id, timestamp, user_id],
        kwargs={"accurate": accurate},
        task_id=f"extract_frame_{frame_id}",
    )
    return result.id


def enqueue_export_frame(
    export_id: str, frame_id: str,
    annotation_id: str | None, user_id: str,
) -> str:
    result = render_export_frame_task.apply_async(
        args=[export_id, frame_id, annotation_id, user_id],
    )
    return result.id


def enqueue_export_clip(
    export_id: str, clip_id: str,
    annotation_id: str | None, burn_in: bool, user_id: str,
) -> str:
    result = render_export_clip_task.apply_async(
        args=[export_id, clip_id, annotation_id, burn_in, user_id],
    )
    return result.id
