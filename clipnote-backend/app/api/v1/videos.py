"""app/api/v1/videos.py — Video upload, CRUD, status, and clips/frames sub-routes."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, File, Form, Query, UploadFile

from app.dependencies import CurrentUser, DBSession, Pagination
from app.schemas.base import APIResponse, PaginationMeta
from app.schemas.domain import ClipCreateRequest, ClipResponse, FrameExtractRequest, FrameResponse, FrameWithAnnotationResponse
from app.schemas.video import VideoListResponse, VideoResponse, VideoStatusResponse, VideoUpdateRequest
from app.services.domain_services import clip_service, frame_service
from app.services.video_service import video_service

router = APIRouter(prefix="/videos", tags=["videos"])


@router.post("", response_model=APIResponse[VideoResponse], status_code=201)
async def upload_video(
    db: DBSession,
    current_user: CurrentUser,
    file: UploadFile = File(...),
    title: str = Form(...),
    description: str | None = Form(None),
    project_id: uuid.UUID | None = Form(None),
):
    from app.schemas.video import VideoUploadRequest
    payload = VideoUploadRequest(title=title, description=description, project_id=project_id)
    video = await video_service.upload(db, current_user.id, file, payload)
    return APIResponse.ok(video)


@router.get("", response_model=APIResponse[list[VideoListResponse]])
async def list_videos(
    db: DBSession,
    current_user: CurrentUser,
    pagination: Pagination,
    search: str | None = Query(None),
    project_id: uuid.UUID | None = Query(None),
    status: str | None = Query(None),
):
    items, total = await video_service.list(
        db, current_user.id, search, project_id, status,
        pagination.offset, pagination.limit,
    )
    return APIResponse.ok(
        items,
        meta=PaginationMeta(
            page=pagination.page,
            limit=pagination.limit,
            total=total,
            has_next=(pagination.offset + pagination.limit) < total,
        ).model_dump(),
    )


@router.get("/{video_id}", response_model=APIResponse[VideoResponse])
async def get_video(video_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    video = await video_service.get(db, video_id, current_user.id)
    return APIResponse.ok(video)


@router.patch("/{video_id}", response_model=APIResponse[VideoResponse])
async def update_video(
    video_id: uuid.UUID, payload: VideoUpdateRequest, db: DBSession, current_user: CurrentUser
):
    video = await video_service.update(db, video_id, current_user.id, payload)
    return APIResponse.ok(video)


@router.delete("/{video_id}", status_code=204, response_model=None)
async def delete_video(video_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    await video_service.delete(db, video_id, current_user.id)


@router.get("/{video_id}/status", response_model=APIResponse[VideoStatusResponse])
async def video_status(video_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    status = await video_service.get_status(db, video_id, current_user.id)
    return APIResponse.ok(status)


# ── Frames list ───────────────────────────────────────────────────────────────
@router.get("/{video_id}/frames", response_model=APIResponse[list[FrameWithAnnotationResponse]])
async def list_video_frames(video_id: uuid.UUID, db: DBSession, current_user: CurrentUser):
    frames = await frame_service.list_for_video(db, video_id, current_user.id)
    return APIResponse.ok(frames)


# ── Clips sub-resource ────────────────────────────────────────────────────────
@router.post("/{video_id}/clips", response_model=APIResponse[ClipResponse], status_code=201)
async def create_clip(
    video_id: uuid.UUID, payload: ClipCreateRequest, db: DBSession, current_user: CurrentUser
):
    clip = await clip_service.create(db, video_id, current_user.id, payload)
    return APIResponse.ok(clip)


# ── Frames sub-resource ───────────────────────────────────────────────────────
@router.post("/{video_id}/frames/extract", response_model=APIResponse[FrameResponse], status_code=202)
async def extract_frame_from_video(
    video_id: uuid.UUID, payload: FrameExtractRequest, db: DBSession, current_user: CurrentUser
):
    frame = await frame_service.extract_from_video(db, video_id, current_user.id, payload)
    return APIResponse.ok(frame)
