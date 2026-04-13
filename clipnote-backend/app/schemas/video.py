from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import Field

from app.schemas.base import AppBaseModel


class VideoUploadRequest(AppBaseModel):
    title: str = Field(max_length=255)
    description: str | None = None
    project_id: uuid.UUID | None = None


class VideoUpdateRequest(AppBaseModel):
    title: str | None = Field(None, max_length=255)
    description: str | None = None
    project_id: uuid.UUID | None = None


class VideoAssetResponse(AppBaseModel):
    id: uuid.UUID
    asset_type: str
    storage_key: str
    url: str | None = None  # presigned URL injected by service
    metadata_: dict | None = Field(None, alias="metadata")
    created_at: datetime


class VideoResponse(AppBaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    project_id: uuid.UUID | None
    title: str
    description: str | None
    original_file_name: str | None
    mime_type: str | None
    file_size: int | None
    duration_seconds: Decimal | None
    width: int | None
    height: int | None
    fps: Decimal | None
    status: str
    thumbnail_url: str | None = None   # presigned URL injected by service
    playback_url: str | None = None    # presigned proxy video URL
    created_at: datetime
    updated_at: datetime


class VideoStatusResponse(AppBaseModel):
    id: uuid.UUID
    status: str
    progress: int | None = None        # 0–100 when available
    error_message: str | None = None


class VideoListResponse(AppBaseModel):
    id: uuid.UUID
    title: str
    status: str
    duration_seconds: Decimal | None
    thumbnail_url: str | None = None
    created_at: datetime
