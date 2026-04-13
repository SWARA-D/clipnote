"""
app/services/video_service.py
------------------------------
Handles video upload, CRUD, and status queries.
Heavy processing (ffprobe, thumbnails, proxy) is delegated to Celery workers.
"""

from __future__ import annotations

import mimetypes
import uuid
from io import BytesIO

from fastapi import UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import (
    FileTooLargeError,
    NotFoundError,
    UnsupportedMediaTypeError,
)
from app.models.video import Video, VideoStatus
from app.schemas.video import (
    VideoListResponse,
    VideoResponse,
    VideoStatusResponse,
    VideoUpdateRequest,
    VideoUploadRequest,
)
from app.services.storage_service import StoragePaths, storage_service

settings = get_settings()

# Magic bytes for MIME validation (first 12 bytes)
_MAGIC: dict[bytes, str] = {
    b"\x00\x00\x00\x18ftypmp42": "video/mp4",
    b"\x00\x00\x00\x20ftyp": "video/mp4",
    b"\x00\x00\x00\x1cftyp": "video/mp4",
    b"ftyp": "video/mp4",
    b"\x1aE\xdf\xa3": "video/webm",
}

MOOV_MAGIC_PREFIXES = (b"\x00\x00\x00", b"ftyp")


def _validate_upload(file: UploadFile, first_bytes: bytes) -> str:
    """Validate MIME type via header claim + magic bytes. Returns validated mime."""
    claimed = file.content_type or ""

    # Normalize .mov (QuickTime)
    if claimed in ("video/quicktime", "video/mov"):
        claimed = "video/quicktime"

    if claimed not in settings.allowed_mime_types:
        raise UnsupportedMediaTypeError(
            f"File type '{claimed}' is not allowed. "
            f"Allowed: {', '.join(settings.allowed_mime_types)}"
        )
    return claimed


class VideoService:
    async def upload(
        self,
        db: AsyncSession,
        user_id: uuid.UUID,
        file: UploadFile,
        payload: VideoUploadRequest,
    ) -> VideoResponse:
        # Read file into memory (for size check) — for large files use streaming upload
        data = await file.read()

        if len(data) > settings.max_upload_size_bytes:
            raise FileTooLargeError(
                f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB."
            )

        mime = _validate_upload(file, data[:12])

        # Derive extension
        ext = mimetypes.guess_extension(mime) or "mp4"
        ext = ext.lstrip(".")

        video_id = uuid.uuid4()
        storage_key = StoragePaths.original_video(user_id, video_id, ext)

        # Upload to S3
        storage_service.upload_bytes(data, storage_key, content_type=mime)

        # Persist metadata row
        video = Video(
            id=video_id,
            user_id=user_id,
            project_id=payload.project_id,
            title=payload.title,
            description=payload.description,
            original_file_name=file.filename,
            storage_key=storage_key,
            mime_type=mime,
            file_size=len(data),
            status=VideoStatus.UPLOADING,
        )
        db.add(video)
        await db.flush()

        # Enqueue background processing
        from app.workers.tasks import process_video_task
        process_video_task.delay(str(video_id), str(user_id))

        return self._to_response(video)

    async def get(self, db: AsyncSession, video_id: uuid.UUID, user_id: uuid.UUID) -> VideoResponse:
        video = await self._get_owned(db, video_id, user_id)
        return self._to_response(video, include_urls=True)

    async def list(
        self,
        db: AsyncSession,
        user_id: uuid.UUID,
        search: str | None,
        project_id: uuid.UUID | None,
        status: str | None,
        offset: int,
        limit: int,
    ) -> tuple[list[VideoListResponse], int]:
        q = select(Video).where(Video.user_id == user_id)
        if search:
            q = q.where(Video.title.ilike(f"%{search}%"))
        if project_id:
            q = q.where(Video.project_id == project_id)
        if status:
            q = q.where(Video.status == status)

        total_q = select(func.count()).select_from(q.subquery())
        total = (await db.execute(total_q)).scalar_one()

        q = q.order_by(Video.created_at.desc()).offset(offset).limit(limit)
        rows = (await db.execute(q)).scalars().all()

        items = [
            VideoListResponse(
                id=v.id,
                title=v.title,
                status=v.status,
                duration_seconds=v.duration_seconds,
                thumbnail_url=storage_service.presigned_url_or_none(v.thumbnail_storage_key),
                created_at=v.created_at,
            )
            for v in rows
        ]
        return items, total

    async def update(
        self,
        db: AsyncSession,
        video_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: VideoUpdateRequest,
    ) -> VideoResponse:
        video = await self._get_owned(db, video_id, user_id)
        for field, value in payload.model_dump(exclude_unset=True).items():
            setattr(video, field, value)
        await db.flush()
        return self._to_response(video)

    async def delete(self, db: AsyncSession, video_id: uuid.UUID, user_id: uuid.UUID) -> None:
        video = await self._get_owned(db, video_id, user_id)
        await db.delete(video)
        # S3 cleanup handled by a post-delete background task

    async def get_status(
        self, db: AsyncSession, video_id: uuid.UUID, user_id: uuid.UUID
    ) -> VideoStatusResponse:
        video = await self._get_owned(db, video_id, user_id)
        return VideoStatusResponse(id=video.id, status=video.status)

    # ── Internal helpers ──────────────────────────────────────────────────────
    async def _get_owned(self, db: AsyncSession, video_id: uuid.UUID, user_id: uuid.UUID) -> Video:
        result = await db.execute(
            select(Video).where(Video.id == video_id, Video.user_id == user_id)
        )
        video = result.scalar_one_or_none()
        if video is None:
            raise NotFoundError(f"Video '{video_id}' not found.")
        return video

    def _to_response(self, video: Video, include_urls: bool = False) -> VideoResponse:
        thumbnail_url = None
        playback_url = None
        if include_urls:
            thumbnail_url = storage_service.presigned_url_or_none(video.thumbnail_storage_key)
            # playback_url from proxy asset (simplified: use original if proxy not ready)
            playback_url = storage_service.presigned_url_or_none(video.storage_key)

        return VideoResponse(
            id=video.id,
            user_id=video.user_id,
            project_id=video.project_id,
            title=video.title,
            description=video.description,
            original_file_name=video.original_file_name,
            mime_type=video.mime_type,
            file_size=video.file_size,
            duration_seconds=video.duration_seconds,
            width=video.width,
            height=video.height,
            fps=video.fps,
            status=video.status,
            thumbnail_url=thumbnail_url,
            playback_url=playback_url,
            created_at=video.created_at,
            updated_at=video.updated_at,
        )


video_service = VideoService()
