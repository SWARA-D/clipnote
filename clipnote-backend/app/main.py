"""
app/main.py
-----------
FastAPI application factory.
Creates the app instance, registers middleware, routes, and exception handlers.
Entry point: uvicorn app.main:app
"""

from __future__ import annotations

from contextlib import asynccontextmanager

import structlog
from sqlalchemy import select
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import v1_router
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.exceptions import register_exception_handlers
from app.core.security import hash_password
from app.middleware.logging import RequestLoggingMiddleware
from app.middleware.rate_limit import RateLimitMiddleware
from app.models.user import User

logger = structlog.get_logger()
settings = get_settings()


async def _seed_demo_user() -> None:
    """Insert demo@clipnote.app / clipnote if it doesn't exist yet."""
    async with AsyncSessionLocal() as session:
        existing = await session.execute(
            select(User).where(User.email == "demo@clipnote.app")
        )
        if existing.scalar_one_or_none() is None:
            session.add(User(
                email="demo@clipnote.app",
                password_hash=hash_password("clipnote"),
                name="Demo User",
            ))
            await session.commit()
            logger.info("clipnote.seed", user="demo@clipnote.app")


# ── Lifespan ──────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown hooks."""
    logger.info("clipnote.startup", env=settings.app_env)
    await _seed_demo_user()
    yield
    logger.info("clipnote.shutdown")


# ── App factory ───────────────────────────────────────────────────────────────
def create_app() -> FastAPI:
    app = FastAPI(
        title="ClipNote API",
        description="Video annotation platform backend.",
        version="1.0.0",
        docs_url="/docs" if not settings.is_production else None,
        redoc_url="/redoc" if not settings.is_production else None,
        lifespan=lifespan,
    )

    # ── Middleware (order matters: outermost first) ────────────────────────────
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.app_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RequestLoggingMiddleware)
    app.add_middleware(RateLimitMiddleware, redis_url=settings.celery_broker_url)

    # ── Exception handlers ────────────────────────────────────────────────────
    register_exception_handlers(app)

    # ── Routers ───────────────────────────────────────────────────────────────
    app.include_router(v1_router)

    # ── Health check ──────────────────────────────────────────────────────────
    @app.get("/health", tags=["meta"], include_in_schema=False)
    async def health():
        return {"status": "ok", "env": settings.app_env}

    return app


app = create_app()
