"""
app/utils/response.py
----------------------
Helpers for building consistent paginated API responses.
"""

from __future__ import annotations

from app.schemas.base import APIResponse, PaginationMeta


def paginated_response(
    items: list,
    total: int,
    page: int,
    limit: int,
) -> APIResponse:
    """Wrap a list of items in the standard envelope with pagination meta."""
    return APIResponse.ok(
        data=items,
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            has_next=(page - 1) * limit + len(items) < total,
        ).model_dump(),
    )
