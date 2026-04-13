"""tests/unit/test_schemas.py — Validates schema business rules."""
from __future__ import annotations

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.schemas.domain import ClipCreateRequest, AnnotationCreateRequest


class TestClipCreateRequest:
    def test_valid_clip(self):
        c = ClipCreateRequest(title="Test", start_time=Decimal("0"), end_time=Decimal("10"))
        assert c.duration_seconds is None  # computed in model, not schema

    def test_end_before_start_raises(self):
        with pytest.raises(ValidationError, match="end_time must be greater"):
            ClipCreateRequest(title="Bad", start_time=Decimal("10"), end_time=Decimal("5"))

    def test_equal_times_raises(self):
        with pytest.raises(ValidationError):
            ClipCreateRequest(title="Bad", start_time=Decimal("5"), end_time=Decimal("5"))

    def test_too_short_raises(self):
        with pytest.raises(ValidationError, match="at least 0.1"):
            ClipCreateRequest(title="Tiny", start_time=Decimal("0"), end_time=Decimal("0.05"))

    def test_negative_start_raises(self):
        with pytest.raises(ValidationError):
            ClipCreateRequest(title="Neg", start_time=Decimal("-1"), end_time=Decimal("5"))


class TestAnnotationCreateRequest:
    def test_valid_empty_annotation(self):
        a = AnnotationCreateRequest(canvas_width=1920, canvas_height=1080)
        assert a.data.objects == []

    def test_zero_canvas_raises(self):
        with pytest.raises(ValidationError):
            AnnotationCreateRequest(canvas_width=0, canvas_height=1080)

    def test_annotation_with_objects(self):
        a = AnnotationCreateRequest(
            canvas_width=1280,
            canvas_height=720,
            data={"objects": [{"id": "1", "type": "rectangle", "x": 0, "y": 0, "width": 10, "height": 10, "stroke": "#f00", "strokeWidth": 1}]},
        )
        assert len(a.data.objects) == 1
