"""
app/services/auth_service.py
-----------------------------
Business logic for registration, login, and token operations.
No HTTP concerns here — raises domain exceptions only.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError, ConflictError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
    verify_password,
)
from app.models.user import User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse, UserResponse


class AuthService:
    async def register(self, db: AsyncSession, payload: RegisterRequest) -> TokenResponse:
        # Check uniqueness
        existing = await db.execute(select(User).where(User.email == payload.email))
        if existing.scalar_one_or_none():
            raise ConflictError(f"Email '{payload.email}' is already registered.")

        user = User(
            email=payload.email,
            password_hash=hash_password(payload.password),
            name=payload.name,
        )
        db.add(user)
        await db.flush()  # get user.id without full commit

        return TokenResponse(
            access_token=create_access_token(str(user.id)),
            refresh_token=create_refresh_token(str(user.id)),
        )

    async def login(self, db: AsyncSession, payload: LoginRequest) -> TokenResponse:
        result = await db.execute(select(User).where(User.email == payload.email))
        user = result.scalar_one_or_none()

        # Constant-time failure: always verify even if user not found
        dummy_hash = "$2b$12$notavalidhashbutenoughcharactersXXXXXXXXXXXXXXXXXXXXX"
        password_ok = verify_password(payload.password, user.password_hash if user else dummy_hash)

        if not user or not password_ok:
            raise AuthenticationError("Invalid email or password.")

        return TokenResponse(
            access_token=create_access_token(str(user.id)),
            refresh_token=create_refresh_token(str(user.id)),
        )

    def get_user_response(self, user: User) -> UserResponse:
        return UserResponse.model_validate(user)


auth_service = AuthService()
