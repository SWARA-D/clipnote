"""
app/services/storage_service.py
--------------------------------
Thin wrapper around boto3 S3 client.
All path conventions live here so nothing else needs to know S3 internals.
"""

from __future__ import annotations

import uuid
from io import BytesIO
from typing import BinaryIO

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings
from app.core.exceptions import StorageError

settings = get_settings()


# ── S3 client (module-level singleton) ───────────────────────────────────────
def _make_client():
    kwargs = dict(
        region_name=settings.s3_region,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key,
    )
    if settings.s3_endpoint_url:
        kwargs["endpoint_url"] = settings.s3_endpoint_url
    return boto3.client("s3", **kwargs)


_s3 = _make_client()


# ── Key conventions ───────────────────────────────────────────────────────────
class StoragePaths:
    @staticmethod
    def original_video(user_id: uuid.UUID, video_id: uuid.UUID, ext: str) -> str:
        return f"videos/{user_id}/{video_id}/original.{ext}"

    @staticmethod
    def proxy_video(user_id: uuid.UUID, video_id: uuid.UUID) -> str:
        return f"videos/{user_id}/{video_id}/proxy.mp4"

    @staticmethod
    def video_thumbnail(user_id: uuid.UUID, video_id: uuid.UUID, index: int = 0) -> str:
        return f"videos/{user_id}/{video_id}/thumb_{index}.jpg"

    @staticmethod
    def clip_file(user_id: uuid.UUID, clip_id: uuid.UUID) -> str:
        return f"clips/{user_id}/{clip_id}/clip.mp4"

    @staticmethod
    def clip_thumbnail(user_id: uuid.UUID, clip_id: uuid.UUID) -> str:
        return f"clips/{user_id}/{clip_id}/thumb.jpg"

    @staticmethod
    def video_sprite(user_id: uuid.UUID, video_id: uuid.UUID) -> str:
        return f"videos/{user_id}/{video_id}/sprite.jpg"

    @staticmethod
    def frame_image(user_id: uuid.UUID, frame_id: uuid.UUID, fmt: str = "png") -> str:
        return f"frames/{user_id}/{frame_id}/frame.{fmt}"

    @staticmethod
    def frame_file(user_id: uuid.UUID, frame_id: uuid.UUID, fmt: str = "png") -> str:
        return f"frames/{user_id}/{frame_id}/frame.{fmt}"

    @staticmethod
    def export_file(user_id: uuid.UUID, export_id: uuid.UUID, ext: str) -> str:
        return f"exports/{user_id}/{export_id}/export.{ext}"


# ── Service ───────────────────────────────────────────────────────────────────
class StorageService:
    def __init__(self, bucket: str = settings.s3_bucket_name) -> None:
        self.bucket = bucket

    def upload_fileobj(
        self,
        fileobj: BinaryIO,
        key: str,
        content_type: str | None = None,
        extra_args: dict | None = None,
    ) -> str:
        """Upload a file-like object to S3. Returns the storage key."""
        args = extra_args or {}
        if content_type:
            args["ContentType"] = content_type
        try:
            _s3.upload_fileobj(fileobj, self.bucket, key, ExtraArgs=args or None)
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"Upload failed: {exc}") from exc
        return key

    def upload_bytes(self, data: bytes, key: str, content_type: str | None = None) -> str:
        return self.upload_fileobj(BytesIO(data), key, content_type)

    def download_bytes(self, key: str) -> bytes:
        try:
            response = _s3.get_object(Bucket=self.bucket, Key=key)
            return response["Body"].read()
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"Download failed: {exc}") from exc

    def delete(self, key: str) -> None:
        try:
            _s3.delete_object(Bucket=self.bucket, Key=key)
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"Delete failed: {exc}") from exc

    def delete_many(self, keys: list[str]) -> None:
        if not keys:
            return
        objects = [{"Key": k} for k in keys]
        try:
            _s3.delete_objects(Bucket=self.bucket, Delete={"Objects": objects})
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"Bulk delete failed: {exc}") from exc

    def presigned_url(self, key: str, expiry: int = settings.s3_presigned_url_expiry) -> str:
        """Generate a time-limited GET URL for a stored object."""
        try:
            url = _s3.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket, "Key": key},
                ExpiresIn=expiry,
            )
        except (BotoCoreError, ClientError) as exc:
            raise StorageError(f"Presigned URL generation failed: {exc}") from exc

        # Rewrite internal Docker hostname to browser-accessible URL
        if settings.s3_endpoint_url and settings.s3_public_endpoint_url:
            url = url.replace(settings.s3_endpoint_url, settings.s3_public_endpoint_url, 1)

        return url

    def presigned_url_or_none(self, key: str | None) -> str | None:
        """Convenience: returns None if key is None."""
        if not key:
            return None
        return self.presigned_url(key)


# Singleton for injection
storage_service = StorageService()
