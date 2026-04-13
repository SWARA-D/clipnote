"""
app/services/storage_paths.py
──────────────────────────────────────────────────────────────────────────────
Canonical S3 key factories.
Add to StoragePaths in storage_service.py, or use this as an addendum.

All keys follow:
    <type>/<user_id>/<entity_id>/<filename>

This structure allows:
  - IAM prefix policies per user
  - CloudFront signed URL patterns
  - Easy bucket lifecycle rules by prefix
"""
import uuid


class StoragePaths:

    @staticmethod
    def video_original(user_id: uuid.UUID, video_id: uuid.UUID, ext: str) -> str:
        return f"videos/{user_id}/{video_id}/original.{ext}"

    @staticmethod
    def video_thumbnail(user_id: uuid.UUID, video_id: uuid.UUID) -> str:
        return f"videos/{user_id}/{video_id}/thumb.jpg"

    @staticmethod
    def video_sprite(user_id: uuid.UUID, video_id: uuid.UUID) -> str:
        return f"videos/{user_id}/{video_id}/sprite.jpg"

    @staticmethod
    def proxy_video(user_id: uuid.UUID, video_id: uuid.UUID) -> str:
        return f"videos/{user_id}/{video_id}/proxy.mp4"

    @staticmethod
    def clip_file(user_id: uuid.UUID, clip_id: uuid.UUID) -> str:
        return f"clips/{user_id}/{clip_id}/clip.mp4"

    @staticmethod
    def clip_thumbnail(user_id: uuid.UUID, clip_id: uuid.UUID) -> str:
        return f"clips/{user_id}/{clip_id}/thumb.jpg"

    @staticmethod
    def frame_file(user_id: uuid.UUID, frame_id: uuid.UUID) -> str:
        return f"frames/{user_id}/{frame_id}/frame.png"

    @staticmethod
    def export_file(user_id: uuid.UUID, export_id: uuid.UUID, ext: str) -> str:
        return f"exports/{user_id}/{export_id}/export.{ext}"
