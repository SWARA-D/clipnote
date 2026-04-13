"""
app/workers/celery_app.py
──────────────────────────────────────────────────────────────────────────────
Celery application factory.

Two queues with different concurrency profiles:
  media   — CPU-heavy FFmpeg work; 2 workers, prefetch=1
  exports — lighter Pillow+FFmpeg compositing; 4 workers

Task routing is declared here so every module that imports celery_app
gets the same queue assignments, even before tasks.py is loaded.
"""

from celery import Celery
from kombu import Exchange, Queue

from app.core.config import get_settings

settings = get_settings()

# ── Exchanges ─────────────────────────────────────────────────────────────────
media_exchange   = Exchange("media",   type="direct")
exports_exchange = Exchange("exports", type="direct")

# ── App ───────────────────────────────────────────────────────────────────────
celery_app = Celery(
    "clipnote",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=["app.workers.tasks"],
)

celery_app.conf.update(
    # Serialization
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    result_expires=86_400,          # keep results for 24 h

    # Reliability
    task_acks_late=True,            # only ack after task completes → safe to crash
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,   # fair dispatch for slow media tasks

    # Visibility
    task_track_started=True,        # STARTED state visible via AsyncResult
    task_send_sent_event=True,

    timezone="UTC",
    enable_utc=True,

    # Queue declarations
    task_queues=[
        Queue("media",   exchange=media_exchange,   routing_key="media"),
        Queue("exports", exchange=exports_exchange, routing_key="exports"),
    ],
    task_default_queue="media",

    # Per-task routing
    task_routes={
        "app.workers.tasks.process_video_task":       {"queue": "media"},
        "app.workers.tasks.generate_clip_task":        {"queue": "media"},
        "app.workers.tasks.extract_frame_task":        {"queue": "media"},
        "app.workers.tasks.render_export_frame_task":  {"queue": "exports"},
        "app.workers.tasks.render_export_clip_task":   {"queue": "exports"},
    },

    # Hard time limits
    task_time_limit=3_600,          # 1 hour absolute
    task_soft_time_limit=3_300,     # 55 min → SoftTimeLimitExceeded raised first
)
