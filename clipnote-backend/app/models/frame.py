from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class Frame(UUIDMixin, Base):
    __tablename__ = "frames"

    video_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("videos.id", ondelete="CASCADE"), index=True)
    clip_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("clips.id", ondelete="CASCADE"), index=True)

    timestamp_seconds: Mapped[Decimal] = mapped_column(Numeric(10, 3), nullable=False)
    frame_index: Mapped[int | None] = mapped_column(Integer)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    # Relationships
    video: Mapped["Video | None"] = relationship(back_populates="frames")  # noqa: F821
    clip: Mapped["Clip | None"] = relationship(back_populates="frames")  # noqa: F821
    annotations: Mapped[list["Annotation"]] = relationship(back_populates="frame", cascade="all, delete-orphan")
