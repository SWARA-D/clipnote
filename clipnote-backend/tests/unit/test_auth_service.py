"""tests/unit/test_auth_service.py"""
from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthenticationError, ConflictError
from app.schemas.auth import LoginRequest, RegisterRequest
from app.services.auth_service import AuthService


@pytest.mark.asyncio
class TestAuthService:
    service = AuthService()

    async def test_register_success(self, db: AsyncSession):
        payload = RegisterRequest(email="new@example.com", password="Password1", name="Alice")
        tokens = await self.service.register(db, payload)
        assert tokens.access_token
        assert tokens.refresh_token
        assert tokens.token_type == "bearer"

    async def test_register_duplicate_email_raises(self, db: AsyncSession):
        payload = RegisterRequest(email="dup@example.com", password="Password1")
        await self.service.register(db, payload)
        with pytest.raises(ConflictError):
            await self.service.register(db, payload)

    async def test_login_success(self, db: AsyncSession, test_user):
        payload = LoginRequest(email=test_user.email, password="Password1")
        tokens = await self.service.login(db, payload)
        assert tokens.access_token

    async def test_login_wrong_password_raises(self, db: AsyncSession, test_user):
        payload = LoginRequest(email=test_user.email, password="WrongPass1")
        with pytest.raises(AuthenticationError):
            await self.service.login(db, payload)

    async def test_login_unknown_email_raises(self, db: AsyncSession):
        payload = LoginRequest(email="nobody@example.com", password="Password1")
        with pytest.raises(AuthenticationError):
            await self.service.login(db, payload)
