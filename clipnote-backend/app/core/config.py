"""
app/core/config.py
------------------
Single source of truth for all environment-driven configuration.
Pydantic-settings validates types at startup; missing required vars
raise a clear error before the app accepts any traffic.
"""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Annotated

from pydantic import AnyHttpUrl, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────────────────
    app_env: str = "development"
    app_secret_key: str
    app_debug: bool = False
    app_cors_origins: list[str] = ["http://localhost:3000"]

    @field_validator("app_cors_origins", mode="before")
    @classmethod
    def parse_cors(cls, v: str | list) -> list[str]:
        if isinstance(v, str):
            return json.loads(v)
        return v

    # ── Database ─────────────────────────────────────────────────────────────
    database_url: str
    database_pool_size: int = 10
    database_max_overflow: int = 20

    # ── Redis ─────────────────────────────────────────────────────────────────
    redis_url: str = "redis://localhost:6379/0"

    # ── JWT ──────────────────────────────────────────────────────────────────
    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 7

    # ── S3 / Object Storage ──────────────────────────────────────────────────
    s3_bucket_name: str
    s3_region: str = "us-east-1"
    s3_access_key_id: str
    s3_secret_access_key: str
    s3_endpoint_url: str | None = None        # None = AWS; set for MinIO/Supabase
    s3_public_endpoint_url: str | None = None  # Browser-reachable URL (e.g. http://localhost:9000)
    s3_presigned_url_expiry: int = 3600

    # ── Upload limits ─────────────────────────────────────────────────────────
    max_upload_size_mb: int = 2048
    allowed_mime_types: list[str] = ["video/mp4", "video/quicktime", "video/webm"]

    @field_validator("allowed_mime_types", mode="before")
    @classmethod
    def parse_mime_types(cls, v: str | list) -> list[str]:
        if isinstance(v, str):
            return json.loads(v)
        return v

    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    # ── Celery ────────────────────────────────────────────────────────────────
    celery_broker_url: str = "redis://localhost:6379/0"
    celery_result_backend: str = "redis://localhost:6379/1"

    # ── FFmpeg ────────────────────────────────────────────────────────────────
    ffmpeg_path: str = "/usr/bin/ffmpeg"
    ffprobe_path: str = "/usr/bin/ffprobe"
    ffmpeg_timeout_seconds: int = 300

    # ── Computed helpers ──────────────────────────────────────────────────────
    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    """Cached singleton — call this everywhere you need settings."""
    return Settings()
