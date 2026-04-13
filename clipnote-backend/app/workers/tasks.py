"""
app/workers/tasks.py
──────────────────────────────────────────────────────────────────────────────
All Celery task definitions.

Every task follows the same pattern:
  1. Acquire idempotency lock (skip if already running/done)
  2. Download source file(s) from S3 to a local tmpdir
  3. Report progress to Redis throughout
  4. Run FFmpeg/Pillow operations
  5. Upload result(s) to S3
  6. Update DB row (sync psycopg2 session — Celery is not async)
  7. Release lock + write completion flag
  8. On any exception: update DB to FAILED, retry up to N times

Error taxonomy:
  ProcessingError  — FFmpeg/Pillow failure; retry up to max_retries
  ValueError       — bad input (missing DB row, invalid params); do NOT retry
  SoftTimeLimitExceeded — task ran too long; mark FAILED, do not retry
"""

from __future__ import annotations

import tempfile
import uuid
from pathlib import Path

import sqlalchemy as sa
from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings
from app.core.exceptions import ProcessingError
from app.models.annotation import Annotation
from app.models.clip import Clip
from app.models.frame import Frame
from app.models.tag_project_export import Export, ExportStatus
from app.models.video import Video, VideoAsset, VideoAssetType, VideoStatus
from app.services.ffmpeg_service import ffmpeg_service
from app.services.storage_service import StoragePaths, storage_service
from app.workers.celery_app import celery_app
from app.workers.idempotency import AlreadyRunning, idempotent
from app.workers.progress import get_redis, make_reporter

settings = get_settings()

# ── Sync DB engine (psycopg2) for workers ────────────────────────────────────
_sync_url = settings.database_url.replace(
    "postgresql+asyncpg://", "postgresql+psycopg2://"
)
_sync_engine = create_engine(_sync_url, pool_pre_ping=True, pool_size=3)
SyncSession = sessionmaker(bind=_sync_engine, expire_on_commit=False)


def _db() -> Session:
    return SyncSession()


# ══════════════════════════════════════════════════════════════════════════════
# TASK 1 — process_video
# ══════════════════════════════════════════════════════════════════════════════
@celery_app.task(
    bind=True, max_retries=3, default_retry_delay=30,
    name="app.workers.tasks.process_video_task",
)
def process_video_task(self, video_id: str, user_id: str) -> None:
    """
    Full video ingestion pipeline:
      ffprobe → thumbnail → sprite sheet → 720p proxy → DB update → status=ready

    Progress:
      5%  downloading
      15% ffprobe
      30% thumbnail
      45% sprite sheet
      50% proxy encode start
      95% proxy encode done
      100% DB committed

    Idempotency: keyed on video_id. If another worker is already processing,
    this invocation exits silently. If already completed, same.
    """
    reporter = make_reporter(self.request.id)
    redis    = get_redis()
    db       = _db()
    vid_uuid = uuid.UUID(video_id)

    try:
        with idempotent(redis, "process_video", video_id) as already_done:
            if already_done:
                return

            # Mark processing in DB
            db.execute(
                sa.update(Video).where(Video.id == vid_uuid)
                .values(status=VideoStatus.PROCESSING)
            )
            db.commit()

            video = db.get(Video, vid_uuid)
            if not video:
                raise ValueError(f"Video {video_id} not found in DB")

            reporter.update(5, "downloading source from S3")

            with tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                src = tmp / "original"

                data = storage_service.download_bytes(video.storage_key)
                src.write_bytes(data)

                # ffprobe
                reporter.update(15, "extracting metadata")
                meta = ffmpeg_service.extract_video_metadata(str(src))
                duration = meta["duration_seconds"]

                # Thumbnail (10% into video or 1 s, whichever is less)
                reporter.update(25, "generating thumbnail")
                thumb_ts  = min(max(duration * 0.1, 1.0), duration - 0.1) if duration > 1 else 0
                thumb_path = str(tmp / "thumb.jpg")
                ffmpeg_service.generate_thumbnail(
                    str(src), thumb_path, timestamp=thumb_ts,
                    on_progress=lambda p, s: reporter.update(25 + p // 10, s),
                )
                thumb_key = StoragePaths.video_thumbnail(uuid.UUID(user_id), vid_uuid)
                storage_service.upload_bytes(
                    open(thumb_path, "rb").read(), thumb_key, content_type="image/jpeg"
                )

                # Sprite sheet (optional — skip if video too short)
                sprite_key = None
                if duration >= 10:
                    reporter.update(38, "generating sprite sheet")
                    sprite_path = str(tmp / "sprite.jpg")
                    ffmpeg_service.generate_thumbnail_grid(
                        str(src), sprite_path, duration_seconds=duration,
                        on_progress=lambda p, s: reporter.update(38 + p // 12, s),
                    )
                    sprite_key = StoragePaths.video_sprite(uuid.UUID(user_id), vid_uuid)
                    storage_service.upload_bytes(
                        open(sprite_path, "rb").read(), sprite_key, content_type="image/jpeg"
                    )

                # 720p proxy
                reporter.update(50, "encoding proxy video")
                proxy_path = str(tmp / "proxy.mp4")
                ffmpeg_service.generate_proxy(
                    str(src), proxy_path,
                    duration_seconds=duration,
                    on_progress=lambda p, s: reporter.update(50 + p // 2, s),
                )
                proxy_key = StoragePaths.proxy_video(uuid.UUID(user_id), vid_uuid)
                storage_service.upload_bytes(
                    open(proxy_path, "rb").read(), proxy_key, content_type="video/mp4"
                )

                # DB commit
                reporter.update(97, "saving to database")
                db.execute(
                    sa.update(Video).where(Video.id == vid_uuid).values(
                        status=VideoStatus.READY,
                        duration_seconds=meta["duration_seconds"],
                        width=meta["width"],
                        height=meta["height"],
                        fps=meta["fps"],
                        thumbnail_storage_key=thumb_key,
                    )
                )
                assets = [
                    VideoAsset(video_id=vid_uuid, asset_type=VideoAssetType.THUMBNAIL,    storage_key=thumb_key),
                    VideoAsset(video_id=vid_uuid, asset_type=VideoAssetType.PROXY_VIDEO,  storage_key=proxy_key),
                ]
                if sprite_key:
                    assets.append(VideoAsset(
                        video_id=vid_uuid, asset_type=VideoAssetType.SPRITE_SHEET,
                        storage_key=sprite_key,
                    ))
                db.add_all(assets)
                db.commit()

            reporter.done()

    except AlreadyRunning:
        return  # silently skip — another worker has it

    except ValueError as exc:
        # Bad input — do not retry
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Video).where(Video.id == vid_uuid)
            .values(status=VideoStatus.FAILED)
        )
        db.commit()
        raise  # let Celery mark as FAILURE without retry

    except SoftTimeLimitExceeded:
        reporter.fail("task exceeded time limit")
        db.rollback()
        db.execute(
            sa.update(Video).where(Video.id == vid_uuid)
            .values(status=VideoStatus.FAILED)
        )
        db.commit()
        raise

    except Exception as exc:
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Video).where(Video.id == vid_uuid)
            .values(status=VideoStatus.FAILED)
        )
        db.commit()
        raise self.retry(exc=exc)

    finally:
        db.close()


# ══════════════════════════════════════════════════════════════════════════════
# TASK 2 — generate_clip
# ══════════════════════════════════════════════════════════════════════════════
@celery_app.task(
    bind=True, max_retries=3, default_retry_delay=30,
    name="app.workers.tasks.generate_clip_task",
)
def generate_clip_task(self, clip_id: str, user_id: str) -> None:
    """
    Trim source video to [start_time, end_time] and generate clip thumbnail.

    Progress:
      5%  downloading
      30% stream-copy trim
      60% thumbnail
      100% done

    Uses stream-copy by default (fast, keyframe-accurate).
    Pass re_encode=True via kwargs for frame-accurate clips (future feature).
    """
    reporter = make_reporter(self.request.id)
    redis    = get_redis()
    db       = _db()
    clip_uuid = uuid.UUID(clip_id)

    try:
        with idempotent(redis, "generate_clip", clip_id) as already_done:
            if already_done:
                return

            clip  = db.get(Clip, clip_uuid)
            video = db.get(Video, clip.video_id) if clip else None
            if not clip or not video:
                raise ValueError(f"Clip {clip_id} or parent video not found")

            reporter.update(5, "downloading source video")

            with tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                src = tmp / "source"
                src.write_bytes(storage_service.download_bytes(video.storage_key))

                # Trim
                reporter.update(15, "trimming clip")
                clip_path = str(tmp / "clip.mp4")
                ffmpeg_service.trim_clip(
                    str(src), clip_path,
                    float(clip.start_time), float(clip.end_time),
                    duration_seconds=float(clip.duration_seconds or 0),
                    on_progress=lambda p, s: reporter.update(15 + p // 4, s),
                )
                clip_key = StoragePaths.clip_file(uuid.UUID(user_id), clip_uuid)
                storage_service.upload_bytes(
                    open(clip_path, "rb").read(), clip_key, content_type="video/mp4"
                )

                # Thumbnail at midpoint
                reporter.update(55, "generating clip thumbnail")
                mid_ts     = float(clip.start_time) + float(clip.duration_seconds or 0) / 2
                thumb_path = str(tmp / "thumb.jpg")
                ffmpeg_service.generate_thumbnail(str(src), thumb_path, timestamp=mid_ts)
                thumb_key = StoragePaths.clip_thumbnail(uuid.UUID(user_id), clip_uuid)
                storage_service.upload_bytes(
                    open(thumb_path, "rb").read(), thumb_key, content_type="image/jpeg"
                )

                reporter.update(90, "saving to database")
                db.execute(
                    sa.update(Clip).where(Clip.id == clip_uuid)
                    .values(storage_key=clip_key, thumbnail_storage_key=thumb_key)
                )
                db.commit()

            reporter.done()

    except AlreadyRunning:
        return
    except ValueError as exc:
        reporter.fail(str(exc)); db.rollback(); raise
    except SoftTimeLimitExceeded:
        reporter.fail("time limit exceeded"); db.rollback(); raise
    except Exception as exc:
        reporter.fail(str(exc)); db.rollback()
        raise self.retry(exc=exc)
    finally:
        db.close()


# ══════════════════════════════════════════════════════════════════════════════
# TASK 3 — extract_frame
# ══════════════════════════════════════════════════════════════════════════════
@celery_app.task(
    bind=True, max_retries=3, default_retry_delay=15,
    name="app.workers.tasks.extract_frame_task",
)
def extract_frame_task(
    self, frame_id: str, video_id: str,
    clip_id: str | None,
    timestamp: float, user_id: str,
    accurate: bool = False,
) -> None:
    """
    Extract a single PNG frame from the source video.

    accurate=False (default) — fast keyframe seek, ±0.5 s (fine for annotation)
    accurate=True  — slow full-decode seek, exact frame (for ML datasets)

    Progress:
      10% downloading
      50% seeking/extracting
      90% uploading
      100% done
    """
    reporter  = make_reporter(self.request.id)
    redis     = get_redis()
    db        = _db()
    frame_uuid = uuid.UUID(frame_id)

    try:
        with idempotent(redis, "extract_frame", frame_id, ttl=120) as already_done:
            if already_done:
                return

            video = db.get(Video, uuid.UUID(video_id))
            if not video:
                raise ValueError(f"Video {video_id} not found")

            reporter.update(10, "downloading source video")

            with tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                src = tmp / "source"
                src.write_bytes(storage_service.download_bytes(video.storage_key))

                frame_path = str(tmp / "frame.png")
                reporter.update(30, f"extracting frame at {timestamp:.3f}s")

                if accurate:
                    ffmpeg_service.extract_frame_accurate(
                        str(src), frame_path, timestamp,
                        on_progress=lambda p, s: reporter.update(30 + p // 3, s),
                    )
                else:
                    ffmpeg_service.extract_frame(
                        str(src), frame_path, timestamp,
                        on_progress=lambda p, s: reporter.update(30 + p // 3, s),
                    )

                reporter.update(80, "uploading frame to S3")
                frame_key = StoragePaths.frame_file(uuid.UUID(user_id), frame_uuid)
                storage_service.upload_bytes(
                    open(frame_path, "rb").read(), frame_key, content_type="image/png"
                )

                # Probe dimensions
                from PIL import Image
                from io import BytesIO
                img  = Image.open(BytesIO(open(frame_path, "rb").read()))
                w, h = img.size

                reporter.update(92, "saving frame metadata")
                db.execute(
                    sa.update(Frame).where(Frame.id == frame_uuid)
                    .values(storage_key=frame_key, width=w, height=h)
                )
                db.commit()

            reporter.done()

    except AlreadyRunning:
        return
    except ValueError as exc:
        reporter.fail(str(exc)); db.rollback(); raise
    except SoftTimeLimitExceeded:
        reporter.fail("time limit exceeded"); db.rollback(); raise
    except Exception as exc:
        reporter.fail(str(exc)); db.rollback()
        raise self.retry(exc=exc)
    finally:
        db.close()


# ══════════════════════════════════════════════════════════════════════════════
# TASK 4 — render_export_frame
# ══════════════════════════════════════════════════════════════════════════════
@celery_app.task(
    bind=True, max_retries=2, default_retry_delay=15,
    name="app.workers.tasks.render_export_frame_task",
)
def render_export_frame_task(
    self, export_id: str, frame_id: str,
    annotation_id: str | None, user_id: str,
) -> None:
    """
    Composite annotation objects onto a PNG frame using Pillow and upload.

    Handles: rectangle, polygon, arrow, text, blur.
    Output: PNG (lossless, preserves annotation color accuracy).

    Progress:
      10% downloading frame
      40% rendering annotations
      80% uploading export
      100% done
    """
    reporter     = make_reporter(self.request.id)
    redis        = get_redis()
    db           = _db()
    export_uuid  = uuid.UUID(export_id)

    try:
        with idempotent(redis, "export_frame", export_id, ttl=300) as already_done:
            if already_done:
                return

            db.execute(
                sa.update(Export).where(Export.id == export_uuid)
                .values(status=ExportStatus.PROCESSING)
            )
            db.commit()

            frame = db.get(Frame, uuid.UUID(frame_id))
            if not frame:
                raise ValueError(f"Frame {frame_id} not found")

            reporter.update(10, "downloading frame")
            frame_bytes = storage_service.download_bytes(frame.storage_key)

            ann_data = None
            if annotation_id:
                ann = db.get(Annotation, uuid.UUID(annotation_id))
                if ann:
                    ann_data = ann.data

            reporter.update(40, "rendering annotations")
            output_bytes = _render_annotated_frame(frame_bytes, ann_data)

            reporter.update(80, "uploading export")
            export_key = StoragePaths.export_file(uuid.UUID(user_id), export_uuid, "png")
            storage_service.upload_bytes(output_bytes, export_key, content_type="image/png")

            reporter.update(95, "saving export record")
            db.execute(
                sa.update(Export).where(Export.id == export_uuid)
                .values(status=ExportStatus.READY, storage_key=export_key)
            )
            db.commit()
            reporter.done()

    except AlreadyRunning:
        return
    except ValueError as exc:
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Export).where(Export.id == export_uuid)
            .values(status=ExportStatus.FAILED, error_message=str(exc)[:500])
        )
        db.commit()
        raise
    except Exception as exc:
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Export).where(Export.id == export_uuid)
            .values(status=ExportStatus.FAILED, error_message=str(exc)[:500])
        )
        db.commit()
        raise self.retry(exc=exc)
    finally:
        db.close()


# ══════════════════════════════════════════════════════════════════════════════
# TASK 5 — render_export_clip
# ══════════════════════════════════════════════════════════════════════════════
@celery_app.task(
    bind=True, max_retries=2, default_retry_delay=30,
    name="app.workers.tasks.render_export_clip_task",
)
def render_export_clip_task(
    self, export_id: str, clip_id: str,
    annotation_id: str | None, burn_in: bool, user_id: str,
) -> None:
    """
    Export a clip, optionally with burned-in annotation overlay.

    burn_in=False → fast S3 copy of existing clip file
    burn_in=True  → render overlay PNG, FFmpeg composite, re-encode

    For blur-only exports, blur_regions are extracted from annotation data
    and passed to burn_blur_regions() for a pure FFmpeg blur pipeline
    (no Pillow overhead).

    Progress:
      5%  initializing
      20% downloading clip + overlay
      25% rendering overlay (Pillow)
      30% burn-in encode start
      90% burn-in encode done
      100% done
    """
    reporter    = make_reporter(self.request.id)
    redis       = get_redis()
    db          = _db()
    export_uuid = uuid.UUID(export_id)

    try:
        with idempotent(redis, "export_clip", export_id, ttl=1800) as already_done:
            if already_done:
                return

            db.execute(
                sa.update(Export).where(Export.id == export_uuid)
                .values(status=ExportStatus.PROCESSING)
            )
            db.commit()

            clip = db.get(Clip, uuid.UUID(clip_id))
            if not clip or not clip.storage_key:
                raise ValueError(f"Clip {clip_id} not ready (no storage_key)")

            reporter.update(5, "downloading clip")

            with tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                clip_path = str(tmp / "clip.mp4")
                clip_path_obj = Path(clip_path)
                clip_path_obj.write_bytes(
                    storage_service.download_bytes(clip.storage_key)
                )

                output_path = str(tmp / "export.mp4")
                duration = float(clip.duration_seconds or 0)

                if burn_in and annotation_id:
                    ann = db.get(Annotation, uuid.UUID(annotation_id))
                    if ann:
                        ann_data = ann.data

                        # Check if we can do pure-FFmpeg blur (no other shapes)
                        blur_only = _is_blur_only(ann_data)

                        if blur_only:
                            reporter.update(20, "running FFmpeg blur pipeline")
                            blur_regions = _extract_blur_regions(ann_data)
                            ffmpeg_service.burn_blur_regions(
                                clip_path, output_path,
                                blur_regions=blur_regions,
                                duration_seconds=duration,
                                on_progress=lambda p, s: reporter.update(20 + int(p * 0.7), s),
                            )
                        else:
                            reporter.update(20, "rendering annotation overlay")
                            overlay_bytes = _render_overlay_image(
                                ann_data, ann.canvas_width, ann.canvas_height
                            )
                            overlay_path = str(tmp / "overlay.png")
                            Path(overlay_path).write_bytes(overlay_bytes)

                            reporter.update(30, "burning annotations into video")
                            ffmpeg_service.burn_annotations(
                                clip_path, overlay_path, output_path,
                                duration_seconds=duration,
                                on_progress=lambda p, s: reporter.update(30 + int(p * 0.6), s),
                            )
                    else:
                        import shutil
                        shutil.copy(clip_path, output_path)
                else:
                    import shutil
                    shutil.copy(clip_path, output_path)

                reporter.update(90, "uploading export")
                export_key = StoragePaths.export_file(uuid.UUID(user_id), export_uuid, "mp4")
                storage_service.upload_bytes(
                    open(output_path, "rb").read(), export_key, content_type="video/mp4"
                )

            reporter.update(97, "saving export record")
            db.execute(
                sa.update(Export).where(Export.id == export_uuid)
                .values(status=ExportStatus.READY, storage_key=export_key)
            )
            db.commit()
            reporter.done()

    except AlreadyRunning:
        return
    except ValueError as exc:
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Export).where(Export.id == export_uuid)
            .values(status=ExportStatus.FAILED, error_message=str(exc)[:500])
        )
        db.commit()
        raise
    except Exception as exc:
        reporter.fail(str(exc))
        db.rollback()
        db.execute(
            sa.update(Export).where(Export.id == export_uuid)
            .values(status=ExportStatus.FAILED, error_message=str(exc)[:500])
        )
        db.commit()
        raise self.retry(exc=exc)
    finally:
        db.close()


# ══════════════════════════════════════════════════════════════════════════════
# Pillow rendering helpers
# ══════════════════════════════════════════════════════════════════════════════

def _render_annotated_frame(frame_bytes: bytes, annotation_data: dict | None) -> bytes:
    """
    Composite annotation shapes onto a frame image.
    Returns PNG bytes.

    Shape support:
      rectangle — outline rect + optional label text above
      polygon   — closed/open polyline with fill
      arrow     — line with arrowhead drawn as small triangle
      text      — text at (x, y)
      blur      — Gaussian blur applied to the crop region in-place

    For production consider Cairo or Skia for anti-aliased vector rendering.
    Pillow's draw primitives are aliased but fast.
    """
    from io import BytesIO
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    img     = Image.open(BytesIO(frame_bytes)).convert("RGBA")
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw    = ImageDraw.Draw(overlay)

    if annotation_data:
        for obj in annotation_data.get("objects", []):
            if not obj.get("visible", True):
                continue
            _draw_object(img, draw, obj)

    composite = Image.alpha_composite(img, overlay).convert("RGB")
    buf = BytesIO()
    composite.save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def _draw_object(img, draw, obj: dict) -> None:
    from PIL import Image, ImageFilter
    obj_type = obj.get("type")
    stroke   = obj.get("stroke", "#ff0000")
    sw       = max(1, int(obj.get("strokeWidth", 2)))

    if obj_type == "rectangle":
        x, y = obj.get("x", 0), obj.get("y", 0)
        w, h = obj.get("width", 0), obj.get("height", 0)
        draw.rectangle([x, y, x + w, y + h], outline=stroke, width=sw)
        label = obj.get("label")
        if label:
            draw.text((x + 4, max(0, y - 18)), label, fill=stroke)

    elif obj_type == "polygon":
        pts = obj.get("points", [])
        if len(pts) >= 6:
            pairs = list(zip(pts[::2], pts[1::2]))
            fill  = obj.get("fill") or None
            draw.polygon(pairs, outline=stroke, fill=fill)

    elif obj_type == "arrow":
        pts = obj.get("points", [])
        if len(pts) >= 4:
            x0, y0, x1, y1 = pts[0], pts[1], pts[2], pts[3]
            draw.line([(x0, y0), (x1, y1)], fill=stroke, width=sw)
            # Arrowhead: small filled triangle at (x1,y1)
            import math
            angle = math.atan2(y1 - y0, x1 - x0)
            size  = sw * 5
            for da in (-0.4, 0.4):
                ax = x1 - size * math.cos(angle + da)
                ay = y1 - size * math.sin(angle + da)
                draw.line([(x1, y1), (ax, ay)], fill=stroke, width=sw)

    elif obj_type == "text":
        x, y = obj.get("x", 0), obj.get("y", 0)
        draw.text((x, y), obj.get("text", ""), fill=obj.get("fill", "#ffffff"))

    elif obj_type == "draw":
        pts = obj.get("points", [])
        if len(pts) >= 4:
            pairs = list(zip(pts[::2], pts[1::2]))
            draw.line(pairs, fill=stroke, width=sw, joint="curve")

    elif obj_type == "blur":
        x  = int(obj.get("x", 0));  y  = int(obj.get("y", 0))
        bw = int(obj.get("width", 50)); bh = int(obj.get("height", 50))
        radius = int(obj.get("blurRadius", 10))
        # Crop, blur, paste back — in-place on img
        region  = img.crop((x, y, x + bw, y + bh))
        blurred = region.filter(ImageFilter.GaussianBlur(radius=radius))
        img.paste(blurred, (x, y))


def _render_overlay_image(annotation_data: dict, width: int, height: int) -> bytes:
    """
    Render annotation objects onto a transparent RGBA PNG.
    Used as the overlay input for FFmpeg burn_annotations().
    blur objects are skipped here — handled by burn_blur_regions() instead.
    """
    from io import BytesIO
    from PIL import Image, ImageDraw

    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw    = ImageDraw.Draw(overlay)

    for obj in annotation_data.get("objects", []):
        if not obj.get("visible", True):
            continue
        if obj.get("type") == "blur":
            continue  # blur is applied on the real video frames by FFmpeg
        _draw_object(overlay, draw, obj)

    buf = BytesIO()
    overlay.save(buf, format="PNG")
    return buf.getvalue()


def _is_blur_only(annotation_data: dict) -> bool:
    """True if all visible objects are blur boxes (enables pure FFmpeg pipeline)."""
    objects = [o for o in annotation_data.get("objects", []) if o.get("visible", True)]
    return bool(objects) and all(o.get("type") == "blur" for o in objects)


def _extract_blur_regions(annotation_data: dict) -> list[dict]:
    return [
        {
            "x": obj.get("x", 0), "y": obj.get("y", 0),
            "width": obj.get("width", 50), "height": obj.get("height", 50),
            "blurRadius": obj.get("blurRadius", 20),
        }
        for obj in annotation_data.get("objects", [])
        if obj.get("visible", True) and obj.get("type") == "blur"
    ]
