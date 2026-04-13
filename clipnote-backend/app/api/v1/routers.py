"""
app/api/v1/clips.py / frames.py / annotations.py / exports.py / tags.py
All remaining routers.
"""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Response
from fastapi.responses import RedirectResponse

from app.dependencies import CurrentUser, DBSession
from app.schemas.base import APIResponse
from app.schemas.domain import (
    AnnotationCreateRequest,
    AnnotationResponse,
    AnnotationUpdateRequest,
    ClipResponse,
    ClipUpdateRequest,
    ExportClipRequest,
    ExportFrameRequest,
    ExportResponse,
    FrameExtractRequest,
    FrameResponse,
    TagAttachRequest,
    TagCreateRequest,
    TagResponse,
)
from app.services.domain_services import (
    annotation_service,
    clip_service,
    export_service,
    frame_service,
)
from app.services.storage_service import storage_service


# ── Clips ─────────────────────────────────────────────────────────────────────
clips_router = APIRouter(prefix="/clips", tags=["clips"])


@clips_router.get("/{clip_id}", response_model=APIResponse[ClipResponse])
async def get_clip(clip_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await clip_service.get(db, clip_id, current_user.id))


@clips_router.patch("/{clip_id}", response_model=APIResponse[ClipResponse])
async def update_clip(
    clip_id: uuid.UUID, payload: ClipUpdateRequest, db: DBSession, current_user: CurrentUser
):
    return APIResponse.ok(await clip_service.update(db, clip_id, current_user.id, payload))


@clips_router.delete("/{clip_id}", status_code=204, response_model=None)
async def delete_clip(clip_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    await clip_service.delete(db, clip_id, current_user.id)


@clips_router.post("/{clip_id}/frames/extract", response_model=APIResponse[FrameResponse], status_code=202)
async def extract_frame_from_clip(
    clip_id: uuid.UUID, payload: FrameExtractRequest, db: DBSession, current_user: CurrentUser
):
    return APIResponse.ok(await frame_service.extract_from_clip(db, clip_id, current_user.id, payload))


# ── Frames ────────────────────────────────────────────────────────────────────
frames_router = APIRouter(prefix="/frames", tags=["frames"])


@frames_router.get("/{frame_id}", response_model=APIResponse[FrameResponse])
async def get_frame(frame_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await frame_service.get(db, frame_id, current_user.id))


@frames_router.post("/{frame_id}/annotations", response_model=APIResponse[AnnotationResponse], status_code=201)
async def create_annotation(
    frame_id: uuid.UUID, payload: AnnotationCreateRequest, db: DBSession, current_user: CurrentUser
):
    return APIResponse.ok(await annotation_service.create(db, frame_id, current_user.id, payload))


@frames_router.get("/{frame_id}/annotations", response_model=APIResponse[list[AnnotationResponse]])
async def list_annotations(frame_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await annotation_service.list_for_frame(db, frame_id, current_user.id))


# ── Annotations ───────────────────────────────────────────────────────────────
annotations_router = APIRouter(prefix="/annotations", tags=["annotations"])


@annotations_router.get("/{annotation_id}", response_model=APIResponse[AnnotationResponse])
async def get_annotation(annotation_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await annotation_service.get(db, annotation_id, current_user.id))


@annotations_router.patch("/{annotation_id}", response_model=APIResponse[AnnotationResponse])
async def update_annotation(
    annotation_id: uuid.UUID,
    payload: AnnotationUpdateRequest,
    db: DBSession,
    current_user: CurrentUser,
):
    return APIResponse.ok(await annotation_service.update(db, annotation_id, current_user.id, payload))


@annotations_router.delete("/{annotation_id}", status_code=204, response_model=None)
async def delete_annotation(annotation_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    await annotation_service.delete(db, annotation_id, current_user.id)


# ── Exports ───────────────────────────────────────────────────────────────────
exports_router = APIRouter(prefix="/exports", tags=["exports"])


@exports_router.post("/frame", response_model=APIResponse[ExportResponse], status_code=202)
async def export_frame(payload: ExportFrameRequest, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await export_service.export_frame(db, current_user.id, payload))


@exports_router.post("/clip", response_model=APIResponse[ExportResponse], status_code=202)
async def export_clip(payload: ExportClipRequest, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await export_service.export_clip(db, current_user.id, payload))


@exports_router.get("", response_model=APIResponse[list[ExportResponse]])
async def list_exports(
    db: DBSession,
    current_user: CurrentUser,
    page: int = 1,
    limit: int = 20,
):
    """List all exports for the current user, newest first."""
    from app.models.tag_project_export import Export as ExportModel
    from sqlalchemy import select
    offset = (page - 1) * limit
    result = await db.execute(
        select(ExportModel)
        .where(ExportModel.user_id == current_user.id)
        .order_by(ExportModel.created_at.desc())
        .offset(offset).limit(limit)
    )
    exports = result.scalars().all()
    return APIResponse.ok([ExportResponse.model_validate(e) for e in exports])


@exports_router.get("/{export_id}", response_model=APIResponse[ExportResponse])
async def get_export(export_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    return APIResponse.ok(await export_service.get(db, export_id, current_user.id))


@exports_router.get("/{export_id}/download")
async def download_export(export_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    """Redirect to a time-limited presigned S3 download URL."""
    exp = await export_service.get(db, export_id, current_user.id)
    if not exp.storage_key:
        from app.core.exceptions import BadRequestError
        raise BadRequestError("Export is not ready for download yet.")
    url = storage_service.presigned_url(exp.storage_key)
    return RedirectResponse(url=url, status_code=302)


# ── Tags ──────────────────────────────────────────────────────────────────────
tags_router = APIRouter(prefix="/tags", tags=["tags"])


@tags_router.post("", response_model=APIResponse[TagResponse], status_code=201)
async def create_tag(payload: TagCreateRequest, db: DBSession, current_user: CurrentUser):
    from app.core.exceptions import ConflictError
    from app.models.tag_project_export import Tag
    from sqlalchemy import select

    existing = await db.execute(
        select(Tag).where(Tag.user_id == current_user.id, Tag.name == payload.name)
    )
    if existing.scalar_one_or_none():
        raise ConflictError(f"Tag '{payload.name}' already exists.")

    tag = Tag(user_id=current_user.id, name=payload.name)
    db.add(tag)
    await db.flush()
    return APIResponse.ok(TagResponse.model_validate(tag))


@tags_router.get("", response_model=APIResponse[list[TagResponse]])
async def list_tags(db: DBSession, current_user: CurrentUser):
    from app.models.tag_project_export import Tag
    from sqlalchemy import select

    result = await db.execute(
        select(Tag).where(Tag.user_id == current_user.id).order_by(Tag.name)
    )
    return APIResponse.ok([TagResponse.model_validate(t) for t in result.scalars().all()])
