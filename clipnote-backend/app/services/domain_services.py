"""
app/services/clip_service.py / frame_service.py / annotation_service.py / export_service.py
All domain services consolidated for the generator.
"""
from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, NotFoundError
from app.models.annotation import Annotation
from app.models.clip import Clip
from app.models.frame import Frame
from app.models.tag_project_export import Export, ExportStatus, ExportType
from app.models.video import Video
from app.schemas.domain import (
    AnnotationCreateRequest,
    AnnotationResponse,
    AnnotationUpdateRequest,
    ClipCreateRequest,
    ClipResponse,
    ClipUpdateRequest,
    ExportClipRequest,
    ExportFrameRequest,
    ExportResponse,
    FrameExtractRequest,
    FrameResponse,
)
from app.services.storage_service import StoragePaths, storage_service


# ══════════════════════════════════════════════════════════════════════════════
# CLIP SERVICE
# ══════════════════════════════════════════════════════════════════════════════
class ClipService:
    async def create(
        self,
        db: AsyncSession,
        video_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: ClipCreateRequest,
    ) -> ClipResponse:
        # Verify ownership and validate timestamps against duration
        result = await db.execute(
            select(Video).where(Video.id == video_id, Video.user_id == user_id)
        )
        video = result.scalar_one_or_none()
        if video is None:
            raise NotFoundError(f"Video '{video_id}' not found.")

        if video.duration_seconds and payload.end_time > Decimal(str(video.duration_seconds)):
            raise BadRequestError(
                f"end_time ({payload.end_time}) exceeds video duration ({video.duration_seconds})."
            )

        clip = Clip(
            video_id=video_id,
            user_id=user_id,
            title=payload.title,
            description=payload.description,
            start_time=payload.start_time,
            end_time=payload.end_time,
        )
        db.add(clip)
        await db.flush()

        # Enqueue clip generation worker
        from app.workers.tasks import generate_clip_task
        generate_clip_task.delay(str(clip.id), str(user_id))

        return self._to_response(clip)

    async def get(self, db: AsyncSession, clip_id: uuid.UUID, user_id: uuid.UUID) -> ClipResponse:
        clip = await self._get_owned(db, clip_id, user_id)
        return self._to_response(clip, include_urls=True)

    async def update(
        self, db: AsyncSession, clip_id: uuid.UUID, user_id: uuid.UUID, payload: ClipUpdateRequest
    ) -> ClipResponse:
        clip = await self._get_owned(db, clip_id, user_id)
        for k, v in payload.model_dump(exclude_unset=True).items():
            setattr(clip, k, v)
        await db.flush()
        return self._to_response(clip)

    async def delete(self, db: AsyncSession, clip_id: uuid.UUID, user_id: uuid.UUID) -> None:
        clip = await self._get_owned(db, clip_id, user_id)
        await db.delete(clip)

    async def _get_owned(self, db: AsyncSession, clip_id: uuid.UUID, user_id: uuid.UUID) -> Clip:
        result = await db.execute(
            select(Clip).where(Clip.id == clip_id, Clip.user_id == user_id)
        )
        clip = result.scalar_one_or_none()
        if clip is None:
            raise NotFoundError(f"Clip '{clip_id}' not found.")
        return clip

    def _to_response(self, clip: Clip, include_urls: bool = False) -> ClipResponse:
        return ClipResponse(
            id=clip.id,
            video_id=clip.video_id,
            user_id=clip.user_id,
            title=clip.title,
            description=clip.description,
            start_time=clip.start_time,
            end_time=clip.end_time,
            duration_seconds=clip.duration_seconds,
            storage_key=clip.storage_key,
            clip_url=storage_service.presigned_url_or_none(clip.storage_key) if include_urls else None,
            thumbnail_url=storage_service.presigned_url_or_none(clip.thumbnail_storage_key) if include_urls else None,
            created_at=clip.created_at,
            updated_at=clip.updated_at,
        )


clip_service = ClipService()


# ══════════════════════════════════════════════════════════════════════════════
# FRAME SERVICE
# ══════════════════════════════════════════════════════════════════════════════
class FrameService:
    async def extract_from_video(
        self,
        db: AsyncSession,
        video_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: FrameExtractRequest,
    ) -> FrameResponse:
        result = await db.execute(
            select(Video).where(Video.id == video_id, Video.user_id == user_id)
        )
        video = result.scalar_one_or_none()
        if video is None:
            raise NotFoundError(f"Video '{video_id}' not found.")
        if video.duration_seconds and payload.timestamp_seconds > Decimal(str(video.duration_seconds)):
            raise BadRequestError("Timestamp exceeds video duration.")

        frame_id = uuid.uuid4()
        storage_key = StoragePaths.frame_image(user_id, frame_id)

        frame = Frame(
            id=frame_id,
            video_id=video_id,
            clip_id=None,
            timestamp_seconds=payload.timestamp_seconds,
            storage_key=storage_key,
        )
        db.add(frame)
        await db.flush()

        from app.workers.tasks import extract_frame_task
        extract_frame_task.delay(str(frame_id), str(video_id), None, float(payload.timestamp_seconds), str(user_id))

        return self._to_response(frame)

    async def extract_from_clip(
        self,
        db: AsyncSession,
        clip_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: FrameExtractRequest,
    ) -> FrameResponse:
        result = await db.execute(
            select(Clip).where(Clip.id == clip_id, Clip.user_id == user_id)
        )
        clip = result.scalar_one_or_none()
        if clip is None:
            raise NotFoundError(f"Clip '{clip_id}' not found.")

        frame_id = uuid.uuid4()
        storage_key = StoragePaths.frame_image(user_id, frame_id)

        # Translate to absolute video timestamp
        abs_timestamp = clip.start_time + payload.timestamp_seconds

        frame = Frame(
            id=frame_id,
            video_id=clip.video_id,
            clip_id=clip_id,
            timestamp_seconds=abs_timestamp,
            storage_key=storage_key,
        )
        db.add(frame)
        await db.flush()

        from app.workers.tasks import extract_frame_task
        extract_frame_task.delay(
            str(frame_id), str(clip.video_id), str(clip_id),
            float(abs_timestamp), str(user_id)
        )
        return self._to_response(frame)

    async def list_for_video(self, db: AsyncSession, video_id: uuid.UUID, user_id: uuid.UUID):
        from app.models.annotation import Annotation
        from app.schemas.domain import FrameWithAnnotationResponse

        result = await db.execute(
            select(Video).where(Video.id == video_id, Video.user_id == user_id)
        )
        if not result.scalar_one_or_none():
            raise NotFoundError(f"Video '{video_id}' not found.")

        result = await db.execute(
            select(Frame)
            .join(Video, Frame.video_id == Video.id)
            .where(Frame.video_id == video_id, Video.user_id == user_id, Frame.width.isnot(None))
            .order_by(Frame.timestamp_seconds)
        )
        frames = result.scalars().all()

        output = []
        for frame in frames:
            ann_result = await db.execute(
                select(Annotation)
                .where(Annotation.frame_id == frame.id)
                .order_by(Annotation.updated_at.desc())
                .limit(1)
            )
            ann = ann_result.scalar_one_or_none()
            output.append(FrameWithAnnotationResponse(
                id=frame.id,
                timestamp_seconds=frame.timestamp_seconds,
                frame_url=storage_service.presigned_url_or_none(frame.storage_key),
                width=frame.width,
                height=frame.height,
                canvas_width=ann.canvas_width if ann else None,
                canvas_height=ann.canvas_height if ann else None,
                annotation_id=str(ann.id) if ann else None,
                annotation_data=ann.data if ann else None,
            ))
        return output

    async def get(self, db: AsyncSession, frame_id: uuid.UUID, user_id: uuid.UUID) -> FrameResponse:
        frame = await self._get_owned(db, frame_id, user_id)
        return self._to_response(frame, include_url=True)

    async def _get_owned(self, db: AsyncSession, frame_id: uuid.UUID, user_id: uuid.UUID) -> Frame:
        # Ownership via video
        result = await db.execute(
            select(Frame).join(Video, Frame.video_id == Video.id)
            .where(Frame.id == frame_id, Video.user_id == user_id)
        )
        frame = result.scalar_one_or_none()
        if frame is None:
            raise NotFoundError(f"Frame '{frame_id}' not found.")
        return frame

    def _to_response(self, frame: Frame, include_url: bool = False) -> FrameResponse:
        return FrameResponse(
            id=frame.id,
            video_id=frame.video_id,
            clip_id=frame.clip_id,
            timestamp_seconds=frame.timestamp_seconds,
            frame_index=frame.frame_index,
            storage_key=frame.storage_key,
            frame_url=storage_service.presigned_url_or_none(frame.storage_key) if include_url else None,
            width=frame.width,
            height=frame.height,
            created_at=frame.created_at,
        )


frame_service = FrameService()


# ══════════════════════════════════════════════════════════════════════════════
# ANNOTATION SERVICE
# ══════════════════════════════════════════════════════════════════════════════
class AnnotationService:
    async def create(
        self,
        db: AsyncSession,
        frame_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: AnnotationCreateRequest,
    ) -> AnnotationResponse:
        # Verify frame ownership
        result = await db.execute(
            select(Frame).join(Video, Frame.video_id == Video.id)
            .where(Frame.id == frame_id, Video.user_id == user_id)
        )
        frame = result.scalar_one_or_none()
        if frame is None:
            raise NotFoundError(f"Frame '{frame_id}' not found.")

        annotation = Annotation(
            user_id=user_id,
            frame_id=frame_id,
            video_id=frame.video_id,
            clip_id=frame.clip_id,
            name=payload.name,
            canvas_width=payload.canvas_width,
            canvas_height=payload.canvas_height,
            data=payload.data.model_dump(),
        )
        db.add(annotation)
        await db.flush()
        return AnnotationResponse.model_validate(annotation)

    async def update(
        self,
        db: AsyncSession,
        annotation_id: uuid.UUID,
        user_id: uuid.UUID,
        payload: AnnotationUpdateRequest,
    ) -> AnnotationResponse:
        ann = await self._get_owned(db, annotation_id, user_id)
        if payload.name is not None:
            ann.name = payload.name
        if payload.data is not None:
            ann.data = payload.data.model_dump()
            ann.version += 1
        await db.flush()
        return AnnotationResponse.model_validate(ann)

    async def get(self, db: AsyncSession, annotation_id: uuid.UUID, user_id: uuid.UUID) -> AnnotationResponse:
        ann = await self._get_owned(db, annotation_id, user_id)
        return AnnotationResponse.model_validate(ann)

    async def list_for_frame(
        self, db: AsyncSession, frame_id: uuid.UUID, user_id: uuid.UUID
    ) -> list[AnnotationResponse]:
        result = await db.execute(
            select(Annotation).where(
                Annotation.frame_id == frame_id,
                Annotation.user_id == user_id,
            ).order_by(Annotation.created_at.desc())
        )
        return [AnnotationResponse.model_validate(a) for a in result.scalars().all()]

    async def delete(self, db: AsyncSession, annotation_id: uuid.UUID, user_id: uuid.UUID) -> None:
        ann = await self._get_owned(db, annotation_id, user_id)
        await db.delete(ann)

    async def _get_owned(
        self, db: AsyncSession, annotation_id: uuid.UUID, user_id: uuid.UUID
    ) -> Annotation:
        result = await db.execute(
            select(Annotation).where(
                Annotation.id == annotation_id,
                Annotation.user_id == user_id,
            )
        )
        ann = result.scalar_one_or_none()
        if ann is None:
            raise NotFoundError(f"Annotation '{annotation_id}' not found.")
        return ann


annotation_service = AnnotationService()


# ══════════════════════════════════════════════════════════════════════════════
# EXPORT SERVICE
# ══════════════════════════════════════════════════════════════════════════════
class ExportService:
    async def export_frame(
        self,
        db: AsyncSession,
        user_id: uuid.UUID,
        payload: ExportFrameRequest,
    ) -> ExportResponse:
        # Validate frame ownership
        result = await db.execute(
            select(Frame).join(Video, Frame.video_id == Video.id)
            .where(Frame.id == payload.frame_id, Video.user_id == user_id)
        )
        if result.scalar_one_or_none() is None:
            raise NotFoundError(f"Frame '{payload.frame_id}' not found.")

        export = Export(
            user_id=user_id,
            export_type=ExportType.FRAME_PNG,
            status=ExportStatus.PENDING,
        )
        db.add(export)
        await db.flush()

        from app.workers.tasks import render_export_frame_task
        render_export_frame_task.delay(
            str(export.id), str(payload.frame_id),
            str(payload.annotation_id) if payload.annotation_id else None,
            str(user_id),
        )
        return self._to_response(export)

    async def export_clip(
        self,
        db: AsyncSession,
        user_id: uuid.UUID,
        payload: ExportClipRequest,
    ) -> ExportResponse:
        result = await db.execute(
            select(Clip).where(Clip.id == payload.clip_id, Clip.user_id == user_id)
        )
        if result.scalar_one_or_none() is None:
            raise NotFoundError(f"Clip '{payload.clip_id}' not found.")

        export_type = (
            ExportType.CLIP_WITH_ANNOTATIONS_MP4
            if payload.burn_in_annotations and payload.annotation_id
            else ExportType.CLIP_MP4
        )
        export = Export(
            user_id=user_id,
            clip_id=payload.clip_id,
            annotation_id=payload.annotation_id,
            export_type=export_type,
            status=ExportStatus.PENDING,
        )
        db.add(export)
        await db.flush()

        from app.workers.tasks import render_export_clip_task
        render_export_clip_task.delay(
            str(export.id), str(payload.clip_id),
            str(payload.annotation_id) if payload.annotation_id else None,
            payload.burn_in_annotations, str(user_id),
        )
        return self._to_response(export)

    async def get(self, db: AsyncSession, export_id: uuid.UUID, user_id: uuid.UUID) -> ExportResponse:
        exp = await self._get_owned(db, export_id, user_id)
        return self._to_response(exp, include_url=True)

    async def _get_owned(
        self, db: AsyncSession, export_id: uuid.UUID, user_id: uuid.UUID
    ) -> Export:
        result = await db.execute(
            select(Export).where(Export.id == export_id, Export.user_id == user_id)
        )
        exp = result.scalar_one_or_none()
        if exp is None:
            raise NotFoundError(f"Export '{export_id}' not found.")
        return exp

    def _to_response(self, exp: Export, include_url: bool = False) -> ExportResponse:
        return ExportResponse(
            id=exp.id,
            export_type=exp.export_type,
            status=exp.status,
            storage_key=exp.storage_key,
            download_url=storage_service.presigned_url_or_none(exp.storage_key) if include_url else None,
            error_message=exp.error_message,
            created_at=exp.created_at,
            updated_at=exp.updated_at,
        )


export_service = ExportService()
