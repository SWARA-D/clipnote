"""
app/schemas/clip.py / frame.py / annotation.py / export.py / tag.py
All domain schemas in one file for brevity; split per module in real projects.
"""
from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field, field_validator, model_validator

from app.schemas.base import AppBaseModel


# ── Clip ──────────────────────────────────────────────────────────────────────
class ClipCreateRequest(AppBaseModel):
    title: str = Field(max_length=255)
    description: str | None = None
    start_time: Decimal = Field(ge=0)
    end_time: Decimal = Field(ge=0)

    @model_validator(mode="after")
    def end_after_start(self) -> "ClipCreateRequest":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be greater than start_time.")
        if (self.end_time - self.start_time) < Decimal("0.1"):
            raise ValueError("Clip must be at least 0.1 seconds long.")
        return self


class ClipUpdateRequest(AppBaseModel):
    title: str | None = Field(None, max_length=255)
    description: str | None = None


class ClipResponse(AppBaseModel):
    id: uuid.UUID
    video_id: uuid.UUID
    user_id: uuid.UUID
    title: str
    description: str | None
    start_time: Decimal
    end_time: Decimal
    duration_seconds: Decimal
    storage_key: str | None
    clip_url: str | None = None   # presigned URL
    thumbnail_url: str | None = None
    created_at: datetime
    updated_at: datetime


# ── Frame ─────────────────────────────────────────────────────────────────────
class FrameExtractRequest(AppBaseModel):
    timestamp_seconds: Decimal = Field(ge=0, description="Timestamp in seconds")


class FrameResponse(AppBaseModel):
    id: uuid.UUID
    video_id: uuid.UUID | None
    clip_id: uuid.UUID | None
    timestamp_seconds: Decimal
    frame_index: int | None
    storage_key: str
    frame_url: str | None = None   # presigned URL
    width: int | None
    height: int | None
    created_at: datetime


# ── Frame with embedded annotation ───────────────────────────────────────────
class FrameWithAnnotationResponse(AppBaseModel):
    id: uuid.UUID
    timestamp_seconds: Decimal
    frame_url: str | None
    width: int | None
    height: int | None
    canvas_width: int | None
    canvas_height: int | None
    annotation_id: str | None
    annotation_data: dict | None  # {objects:[...], meta:{startTime, endTime}}


# ── Annotation ────────────────────────────────────────────────────────────────
class AnnotationObjectBase(AppBaseModel):
    """Minimal validation — full shape-specific validation lives on the frontend."""
    id: str
    type: Literal["rectangle", "polygon", "arrow", "text", "blur"]
    x: float
    y: float
    rotation: float | None = None
    locked: bool = False
    visible: bool = True


class AnnotationData(AppBaseModel):
    objects: list[dict[str, Any]] = Field(default_factory=list)
    meta: dict[str, Any] | None = None  # {startTime: float, endTime: float}


class AnnotationCreateRequest(AppBaseModel):
    name: str | None = Field(None, max_length=255)
    canvas_width: int = Field(gt=0)
    canvas_height: int = Field(gt=0)
    data: AnnotationData = Field(default_factory=AnnotationData)


class AnnotationUpdateRequest(AppBaseModel):
    name: str | None = Field(None, max_length=255)
    data: AnnotationData | None = None


class AnnotationResponse(AppBaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    frame_id: uuid.UUID | None
    clip_id: uuid.UUID | None
    video_id: uuid.UUID | None
    name: str | None
    version: int
    canvas_width: int
    canvas_height: int
    data: dict
    created_at: datetime
    updated_at: datetime


# ── Tag ───────────────────────────────────────────────────────────────────────
class TagCreateRequest(AppBaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name")
    @classmethod
    def lowercase_name(cls, v: str) -> str:
        return v.lower().strip()


class TagAttachRequest(AppBaseModel):
    tag_ids: list[uuid.UUID] = Field(min_length=1)


class TagResponse(AppBaseModel):
    id: uuid.UUID
    name: str
    created_at: datetime


# ── Export ────────────────────────────────────────────────────────────────────
class ExportFrameRequest(AppBaseModel):
    frame_id: uuid.UUID
    annotation_id: uuid.UUID | None = None
    format: Literal["png", "jpeg"] = "png"


class ExportClipRequest(AppBaseModel):
    clip_id: uuid.UUID
    annotation_id: uuid.UUID | None = None
    burn_in_annotations: bool = False
    format: Literal["mp4"] = "mp4"


class ExportResponse(AppBaseModel):
    id: uuid.UUID
    export_type: str
    status: str
    storage_key: str | None
    download_url: str | None = None
    task_id: str | None = None
    error_message: str | None
    created_at: datetime
    updated_at: datetime
