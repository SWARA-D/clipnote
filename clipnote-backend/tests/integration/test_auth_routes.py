"""tests/integration/test_auth_routes.py"""
from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
class TestAuthRoutes:

    async def test_register_returns_tokens(self, client: AsyncClient):
        resp = await client.post("/api/v1/auth/register", json={
            "email": "alice@example.com",
            "password": "Password1",
            "name": "Alice",
        })
        assert resp.status_code == 201
        body = resp.json()
        assert body["data"]["access_token"]
        assert body["data"]["token_type"] == "bearer"

    async def test_register_duplicate_returns_409(self, client: AsyncClient):
        payload = {"email": "bob@example.com", "password": "Password1"}
        await client.post("/api/v1/auth/register", json=payload)
        resp = await client.post("/api/v1/auth/register", json=payload)
        assert resp.status_code == 409

    async def test_register_weak_password_returns_422(self, client: AsyncClient):
        resp = await client.post("/api/v1/auth/register", json={
            "email": "weak@example.com",
            "password": "short",
        })
        assert resp.status_code == 422

    async def test_login_success(self, client: AsyncClient):
        await client.post("/api/v1/auth/register", json={
            "email": "carol@example.com",
            "password": "Password1",
        })
        resp = await client.post("/api/v1/auth/login", json={
            "email": "carol@example.com",
            "password": "Password1",
        })
        assert resp.status_code == 200
        assert resp.json()["data"]["access_token"]

    async def test_login_bad_credentials_returns_401(self, client: AsyncClient):
        resp = await client.post("/api/v1/auth/login", json={
            "email": "nobody@example.com",
            "password": "Password1",
        })
        assert resp.status_code == 401

    async def test_me_requires_auth(self, client: AsyncClient):
        resp = await client.get("/api/v1/auth/me")
        assert resp.status_code == 401

    async def test_me_returns_user(self, client: AsyncClient, auth_headers: dict):
        resp = await client.get("/api/v1/auth/me", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["data"]["email"] == "testuser@example.com"

    async def test_invalid_token_returns_401(self, client: AsyncClient):
        resp = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": "Bearer not.a.real.token"},
        )
        assert resp.status_code == 401
