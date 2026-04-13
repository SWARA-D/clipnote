"""
app/dependencies.py
-------------------
FastAPI dependency functions injected into route handlers.
Keeps routers thin — no auth or session logic leaks into them.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import Depends, Header, Query
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.exceptions import AuthenticationError, NotFoundError
from app.core.security import decode_token
from app.models.user import User


# ── Database session ──────────────────────────────────────────────────────────
DBSession = Annotated[AsyncSession, Depends(get_db)]


# ── Auth ──────────────────────────────────────────────────────────────────────
async def _get_current_user(
    db: DBSession,
    authorization: str | None = Header(default=None),
) -> User:
    """
    Extracts Bearer token from Authorization header,
    validates JWT, and returns the User ORM object.
    Raises AuthenticationError on any failure.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise AuthenticationError("Missing or invalid Authorization header.")

    token = authorization.removeprefix("Bearer ").strip()

    try:
        payload = decode_token(token)
    except JWTError:
        raise AuthenticationError("Token is invalid or expired.")

    if payload.get("type") != "access":
        raise AuthenticationError("Invalid token type.")

    user_id_str = payload.get("sub")
    if not user_id_str:
        raise AuthenticationError("Token payload is malformed.")

    try:
        user_id = uuid.UUID(user_id_str)
    except ValueError:
        raise AuthenticationError("Token payload is malformed.")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None:
        raise AuthenticationError("User not found.")

    return user


CurrentUser = Annotated[User, Depends(_get_current_user)]


# ── Pagination ────────────────────────────────────────────────────────────────
class PaginationParams:
    def __init__(
        self,
        page: int = Query(default=1, ge=1, description="Page number (1-indexed)"),
        limit: int = Query(default=20, ge=1, le=100, description="Items per page"),
    ) -> None:
        self.page = page
        self.limit = limit

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.limit


Pagination = Annotated[PaginationParams, Depends(PaginationParams)]
