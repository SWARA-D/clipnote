"""
app/schemas/base.py
-------------------
Shared schema building blocks used across all domain schemas.
"""

from __future__ import annotations

from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict

T = TypeVar("T")


class AppBaseModel(BaseModel):
    """Common config for all schemas."""
    model_config = ConfigDict(
        from_attributes=True,          # ORM → schema conversion
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class APIResponse(AppBaseModel, Generic[T]):
    """Standard API envelope: { data, error, meta }"""
    data: T | None = None
    error: dict | None = None
    meta: dict | None = None

    @classmethod
    def ok(cls, data: T, meta: dict | None = None) -> "APIResponse[T]":
        return cls(data=data, meta=meta)

    @classmethod
    def err(cls, code: str, message: str) -> "APIResponse[None]":
        return cls(error={"code": code, "message": message})


class PaginationMeta(AppBaseModel):
    page: int
    limit: int
    total: int
    has_next: bool
