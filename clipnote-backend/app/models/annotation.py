from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDMixin


class Annotation(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "annotations"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    frame_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("frames.id", ondelete="CASCADE"), index=True)
    clip_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("clips.id", ondelete="SET NULL"))
    video_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("videos.id", ondelete="SET NULL"))

    name: Mapped[str | None] = mapped_column(String(255))
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    canvas_width: Mapped[int] = mapped_column(Integer, nullable=False)
    canvas_height: Mapped[int] = mapped_column(Integer, nullable=False)

    # The full annotation payload as JSON
    data: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    # Relationships
    frame: Mapped["Frame | None"] = relationship(back_populates="annotations")  # noqa: F821
    clip: Mapped["Clip | None"] = relationship(back_populates="annotations")  # noqa: F821

    def __repr__(self) -> str:
        return f"<Annotation id={self.id} name={self.name!r} v={self.version}>"
