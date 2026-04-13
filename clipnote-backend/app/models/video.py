from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import BigInteger, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class VideoStatus:
    UPLOADING = "uploading"
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"


class VideoAssetType:
    THUMBNAIL = "thumbnail"
    PROXY_VIDEO = "proxy_video"
    WAVEFORM = "waveform"
    SPRITE_SHEET = "sprite_sheet"


class Video(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "videos"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), index=True)

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    original_file_name: Mapped[str | None] = mapped_column(String(512))
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str | None] = mapped_column(String(100))
    file_size: Mapped[int | None] = mapped_column(BigInteger)

    # FFprobe-populated fields
    duration_seconds: Mapped[Decimal | None] = mapped_column(Numeric(10, 3))
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    fps: Mapped[Decimal | None] = mapped_column(Numeric(8, 3))

    status: Mapped[str] = mapped_column(String(50), nullable=False, default=VideoStatus.UPLOADING, index=True)
    thumbnail_storage_key: Mapped[str | None] = mapped_column(Text)

    # Relationships
    user: Mapped["User"] = relationship(back_populates="videos")  # noqa: F821
    project: Mapped["Project | None"] = relationship(back_populates="videos")  # noqa: F821
    assets: Mapped[list["VideoAsset"]] = relationship(back_populates="video", cascade="all, delete-orphan")
    clips: Mapped[list["Clip"]] = relationship(back_populates="video", cascade="all, delete-orphan")  # noqa: F821
    frames: Mapped[list["Frame"]] = relationship(back_populates="video", cascade="all, delete-orphan")  # noqa: F821
    tags: Mapped[list["VideoTag"]] = relationship(back_populates="video", cascade="all, delete-orphan")

    def __repr__(self) -> str:
        return f"<Video id={self.id} title={self.title!r} status={self.status}>"


class VideoAsset(UUIDMixin, Base):
    __tablename__ = "video_assets"

    video_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), nullable=False, index=True)
    asset_type: Mapped[str] = mapped_column(String(50), nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )

    video: Mapped["Video"] = relationship(back_populates="assets")


class VideoTag(Base):
    """Many-to-many join table: videos ↔ tags."""
    __tablename__ = "video_tags"

    video_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)

    video: Mapped["Video"] = relationship(back_populates="tags")
    tag: Mapped["Tag"] = relationship(back_populates="videos")  # noqa: F821
