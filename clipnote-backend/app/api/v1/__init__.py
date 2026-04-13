"""app/api/v1/__init__.py — Assembles the v1 API router."""
from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.videos import router as videos_router
from app.api.v1.library import router as library_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.routers import (
    clips_router,
    frames_router,
    annotations_router,
    exports_router,
    tags_router,
)

v1_router = APIRouter(prefix="/api/v1")

v1_router.include_router(auth_router)
v1_router.include_router(videos_router)
v1_router.include_router(clips_router)
v1_router.include_router(frames_router)
v1_router.include_router(annotations_router)
v1_router.include_router(exports_router)
v1_router.include_router(tags_router)
v1_router.include_router(library_router)
v1_router.include_router(jobs_router)
