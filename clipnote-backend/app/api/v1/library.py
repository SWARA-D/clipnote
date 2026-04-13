"""
app/api/v1/library.py
──────────────────────────────────────────────────────────────────────────────
Unified library search + tag attachment.

GET  /library                — search across videos, clips, and annotations
POST /videos/{id}/tags       — attach tags to a video
POST /clips/{id}/tags        — attach tags to a clip
DELETE /videos/{id}/tags/{tag_id}
DELETE /clips/{id}/tags/{tag_id}
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Literal, Optional

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.dependencies import CurrentUser, DBSession
from app.models.annotation import Annotation
from app.models.clip import Clip
from app.models.tag_project_export import Tag
from app.models.video import VideoTag
from app.models.clip import ClipTag
from app.models.video import Video, VideoStatus
from app.schemas.base import APIResponse, PaginationMeta as PaginatedMeta
from app.schemas.domain import ClipResponse, AnnotationResponse
from app.schemas.video import VideoResponse
from app.core.exceptions import NotFoundError

router = APIRouter(tags=["library"])


# ── Dashboard stats ───────────────────────────────────────────────────────────

class DashboardStats(BaseModel):
    total_videos: int
    total_clips: int
    total_annotations: int


@router.get("/dashboard/stats", response_model=APIResponse[DashboardStats])
async def get_dashboard_stats(
    db: DBSession,
    current_user: CurrentUser,
) -> APIResponse[DashboardStats]:
    """Single-request count of videos, clips, and annotations for the dashboard."""
    vid_count, clip_count, ann_count = await asyncio.gather(
        db.execute(select(func.count()).select_from(
            select(Video).where(Video.user_id == current_user.id, Video.status == VideoStatus.READY).subquery()
        )),
        db.execute(select(func.count()).select_from(
            select(Clip).where(Clip.user_id == current_user.id).subquery()
        )),
        db.execute(select(func.count()).select_from(
            select(Annotation).where(Annotation.user_id == current_user.id).subquery()
        )),
    )
    return APIResponse.ok(DashboardStats(
        total_videos=vid_count.scalar_one(),
        total_clips=clip_count.scalar_one(),
        total_annotations=ann_count.scalar_one(),
    ))


# ── Unified library search ────────────────────────────────────────────────────

class LibraryItem(BaseModel):
    kind: Literal["video", "clip", "annotation"]
    id: uuid.UUID
    title: Optional[str] = None
    created_at: Optional[str] = None
    thumbnail_url: Optional[str] = None
    tags: list[str] = []
    video_id: Optional[uuid.UUID] = None   # annotations only
    frame_id: Optional[uuid.UUID] = None   # annotations only


class LibraryResponse(BaseModel):
    items: list[LibraryItem]
    meta: PaginatedMeta


@router.get("/library", response_model=APIResponse[LibraryResponse])
async def get_library(
    db: DBSession,
    current_user: CurrentUser,
    search: Optional[str] = Query(None, description="Full-text search on title/text"),
    type: Optional[Literal["video", "clip", "annotation"]] = Query(None),
    tag: Optional[str] = Query(None, description="Filter by tag name"),
    project_id: Optional[uuid.UUID] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(24, ge=1, le=100),
) -> APIResponse[LibraryResponse]:
    """
    Unified paginated library across videos, clips, and annotations.
    Results are sorted by created_at DESC (newest first).
    """
    from app.services.storage_service import storage_service

    items: list[LibraryItem] = []
    offset = (page - 1) * limit
    total = 0

    # ── Videos ───────────────────────────────────────────────────────────────
    if type in (None, "video"):
        q = select(Video).where(
            Video.user_id == current_user.id,
            Video.status == VideoStatus.READY,
        )
        if search:
            q = q.where(Video.title.ilike(f"%{search}%"))
        if project_id:
            q = q.where(Video.project_id == project_id)
        if tag:
            q = q.join(VideoTag, VideoTag.video_id == Video.id)\
                 .join(Tag, Tag.id == VideoTag.tag_id)\
                 .where(Tag.name == tag)

        if type == "video":
            count_q = select(func.count()).select_from(q.subquery())
            total = (await db.execute(count_q)).scalar_one()
            q = q.order_by(Video.created_at.desc()).offset(offset).limit(limit)
        else:
            q = q.order_by(Video.created_at.desc())

        result = await db.execute(q)
        videos = result.scalars().all()

        # Fetch tags for these videos
        video_ids = [v.id for v in videos]
        tag_map: dict[uuid.UUID, list[str]] = {vid: [] for vid in video_ids}
        if video_ids:
            tag_result = await db.execute(
                select(VideoTag.video_id, Tag.name)
                .join(Tag, Tag.id == VideoTag.tag_id)
                .where(VideoTag.video_id.in_(video_ids))
            )
            for vid_id, tag_name in tag_result.all():
                tag_map[vid_id].append(tag_name)

        for v in videos:
            thumb_url = (
                storage_service.presigned_url(v.thumbnail_storage_key)
                if v.thumbnail_storage_key else None
            )
            items.append(LibraryItem(
                kind="video",
                id=v.id,
                title=v.title,
                created_at=v.created_at.isoformat() if v.created_at else None,
                thumbnail_url=thumb_url,
                tags=tag_map.get(v.id, []),
            ))

    # ── Clips ─────────────────────────────────────────────────────────────────
    if type in (None, "clip"):
        q = select(Clip).where(Clip.user_id == current_user.id)
        if search:
            q = q.where(Clip.title.ilike(f"%{search}%"))
        if tag:
            q = q.join(ClipTag, ClipTag.clip_id == Clip.id)\
                 .join(Tag, Tag.id == ClipTag.tag_id)\
                 .where(Tag.name == tag)

        if type == "clip":
            count_q = select(func.count()).select_from(q.subquery())
            total = (await db.execute(count_q)).scalar_one()
            q = q.order_by(Clip.created_at.desc()).offset(offset).limit(limit)
        else:
            q = q.order_by(Clip.created_at.desc())

        result = await db.execute(q)
        clips = result.scalars().all()

        clip_ids = [c.id for c in clips]
        ctag_map: dict[uuid.UUID, list[str]] = {cid: [] for cid in clip_ids}
        if clip_ids:
            ctag_result = await db.execute(
                select(ClipTag.clip_id, Tag.name)
                .join(Tag, Tag.id == ClipTag.tag_id)
                .where(ClipTag.clip_id.in_(clip_ids))
            )
            for cid, tag_name in ctag_result.all():
                ctag_map[cid].append(tag_name)

        for c in clips:
            thumb_url = (
                storage_service.presigned_url(c.thumbnail_storage_key)
                if c.thumbnail_storage_key else None
            )
            items.append(LibraryItem(
                kind="clip",
                id=c.id,
                title=c.title,
                created_at=c.created_at.isoformat() if c.created_at else None,
                thumbnail_url=thumb_url,
                tags=ctag_map.get(c.id, []),
            ))

    # ── Annotations ───────────────────────────────────────────────────────────
    if type in (None, "annotation"):
        q = select(Annotation).where(Annotation.user_id == current_user.id)
        if search:
            q = q.where(Annotation.name.ilike(f"%{search}%"))

        if type == "annotation":
            count_q = select(func.count()).select_from(q.subquery())
            total = (await db.execute(count_q)).scalar_one()
            q = q.order_by(Annotation.created_at.desc()).offset(offset).limit(limit)
        else:
            q = q.order_by(Annotation.created_at.desc())

        result = await db.execute(q)
        annotations = result.scalars().all()
        for a in annotations:
            items.append(LibraryItem(
                kind="annotation",
                id=a.id,
                title=a.name or f"Annotation {str(a.id)[:8]}",
                created_at=a.created_at.isoformat() if a.created_at else None,
                video_id=a.video_id,
                frame_id=a.frame_id,
            ))

    # Sort all items together by created_at desc, then paginate
    if type is None:
        items.sort(key=lambda x: x.created_at or "", reverse=True)
        total = len(items)
        items = items[offset: offset + limit]

    return APIResponse.ok(LibraryResponse(
        items=items,
        meta=PaginatedMeta(page=page, limit=limit, total=total, has_next=total > page * limit),
    ))


# ── Tag attachment ─────────────────────────────────────────────────────────────

class TagAttachBody(BaseModel):
    tag_ids: list[uuid.UUID]


@router.post("/videos/{video_id}/tags", response_model=APIResponse[dict], status_code=200)
async def attach_tags_to_video(
    video_id: uuid.UUID,
    body: TagAttachBody,
    db: DBSession,
    current_user: CurrentUser,
) -> APIResponse[dict]:
    result = await db.execute(
        select(Video).where(Video.id == video_id, Video.user_id == current_user.id)
    )
    if not result.scalar_one_or_none():
        raise NotFoundError(f"Video {video_id} not found")

    # Delete existing tags and re-insert (simple replace semantics)
    from sqlalchemy import delete
    await db.execute(delete(VideoTag).where(VideoTag.video_id == video_id))
    for tag_id in body.tag_ids:
        db.add(VideoTag(video_id=video_id, tag_id=tag_id))
    await db.flush()

    return APIResponse.ok({"attached": len(body.tag_ids)})


@router.post("/clips/{clip_id}/tags", response_model=APIResponse[dict], status_code=200)
async def attach_tags_to_clip(
    clip_id: uuid.UUID,
    body: TagAttachBody,
    db: DBSession,
    current_user: CurrentUser,
) -> APIResponse[dict]:
    result = await db.execute(
        select(Clip).where(Clip.id == clip_id, Clip.user_id == current_user.id)
    )
    if not result.scalar_one_or_none():
        raise NotFoundError(f"Clip {clip_id} not found")

    from sqlalchemy import delete
    await db.execute(delete(ClipTag).where(ClipTag.clip_id == clip_id))
    for tag_id in body.tag_ids:
        db.add(ClipTag(clip_id=clip_id, tag_id=tag_id))
    await db.flush()

    return APIResponse.ok({"attached": len(body.tag_ids)})


@router.delete("/videos/{video_id}/tags/{tag_id}", status_code=204, response_model=None)
async def detach_tag_from_video(
    video_id: uuid.UUID,
    tag_id: uuid.UUID,
    db: DBSession,
    current_user: CurrentUser,
) -> None:
    # Ownership check
    result = await db.execute(
        select(Video).where(Video.id == video_id, Video.user_id == current_user.id)
    )
    if not result.scalar_one_or_none():
        raise NotFoundError(f"Video {video_id} not found")

    from sqlalchemy import delete
    await db.execute(
        delete(VideoTag).where(VideoTag.video_id == video_id, VideoTag.tag_id == tag_id)
    )
    await db.flush()


@router.delete("/clips/{clip_id}/tags/{tag_id}", status_code=204, response_model=None)
async def detach_tag_from_clip(
    clip_id: uuid.UUID,
    tag_id: uuid.UUID,
    db: DBSession,
    current_user: CurrentUser,
) -> None:
    result = await db.execute(
        select(Clip).where(Clip.id == clip_id, Clip.user_id == current_user.id)
    )
    if not result.scalar_one_or_none():
        raise NotFoundError(f"Clip {clip_id} not found")

    from sqlalchemy import delete
    await db.execute(
        delete(ClipTag).where(ClipTag.clip_id == clip_id, ClipTag.tag_id == tag_id)
    )
    await db.flush()
