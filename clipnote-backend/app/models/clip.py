from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class Clip(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "clips"

    video_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)

    start_time: Mapped[Decimal] = mapped_column(Numeric(10, 3), nullable=False)
    end_time: Mapped[Decimal] = mapped_column(Numeric(10, 3), nullable=False)

    # Populated after worker finishes
    storage_key: Mapped[str | None] = mapped_column(Text)
    thumbnail_storage_key: Mapped[str | None] = mapped_column(Text)

    # Relationships
    video: Mapped["Video"] = relationship(back_populates="clips")  # noqa: F821
    frames: Mapped[list["Frame"]] = relationship(back_populates="clip", cascade="all, delete-orphan")  # noqa: F821
    annotations: Mapped[list["Annotation"]] = relationship(back_populates="clip")  # noqa: F821
    tags: Mapped[list["ClipTag"]] = relationship(back_populates="clip", cascade="all, delete-orphan")

    @property
    def duration_seconds(self) -> Decimal:
        return self.end_time - self.start_time

    def __repr__(self) -> str:
        return f"<Clip id={self.id} title={self.title!r} [{self.start_time}–{self.end_time}]>"


class ClipTag(Base):
    __tablename__ = "clip_tags"

    clip_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("clips.id", ondelete="CASCADE"), primary_key=True)
    tag_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True)

    clip: Mapped["Clip"] = relationship(back_populates="tags")
    tag: Mapped["Tag"] = relationship(back_populates="clips")  # noqa: F821
