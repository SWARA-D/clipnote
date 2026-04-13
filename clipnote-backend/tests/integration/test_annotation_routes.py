"""tests/integration/test_annotation_routes.py"""
from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.frame import Frame
from app.models.video import Video, VideoStatus


async def _seed_video_and_frame(db: AsyncSession, user_id: uuid.UUID) -> tuple[Video, Frame]:
    """Helper: insert a ready video and extracted frame."""
    video = Video(
        id=uuid.uuid4(),
        user_id=user_id,
        title="Test Video",
        storage_key=f"videos/{user_id}/test/original.mp4",
        status=VideoStatus.READY,
        duration_seconds=60,
        width=1920,
        height=1080,
    )
    db.add(video)
    await db.flush()

    frame = Frame(
        id=uuid.uuid4(),
        video_id=video.id,
        timestamp_seconds=5.0,
        storage_key=f"frames/{user_id}/{uuid.uuid4()}/frame.png",
        width=1920,
        height=1080,
    )
    db.add(frame)
    await db.flush()

    return video, frame


@pytest.mark.asyncio
class TestAnnotationRoutes:

    async def test_create_annotation(
        self, client: AsyncClient, db: AsyncSession, test_user, auth_headers: dict
    ):
        _, frame = await _seed_video_and_frame(db, test_user.id)

        resp = await client.post(
            f"/api/v1/frames/{frame.id}/annotations",
            json={
                "name": "My first annotation",
                "canvas_width": 1920,
                "canvas_height": 1080,
                "data": {
                    "objects": [
                        {
                            "id": "obj_1",
                            "type": "rectangle",
                            "x": 100,
                            "y": 100,
                            "width": 200,
                            "height": 150,
                            "stroke": "#ff0000",
                            "strokeWidth": 2,
                        }
                    ]
                },
            },
            headers=auth_headers,
        )
        assert resp.status_code == 201
        data = resp.json()["data"]
        assert data["name"] == "My first annotation"
        assert data["version"] == 1
        assert len(data["data"]["objects"]) == 1

    async def test_list_annotations_for_frame(
        self, client: AsyncClient, db: AsyncSession, test_user, auth_headers: dict
    ):
        _, frame = await _seed_video_and_frame(db, test_user.id)

        # Create two annotations
        for name in ("Anno A", "Anno B"):
            await client.post(
                f"/api/v1/frames/{frame.id}/annotations",
                json={"name": name, "canvas_width": 1280, "canvas_height": 720, "data": {"objects": []}},
                headers=auth_headers,
            )

        resp = await client.get(f"/api/v1/frames/{frame.id}/annotations", headers=auth_headers)
        assert resp.status_code == 200
        assert len(resp.json()["data"]) == 2

    async def test_update_annotation_increments_version(
        self, client: AsyncClient, db: AsyncSession, test_user, auth_headers: dict
    ):
        _, frame = await _seed_video_and_frame(db, test_user.id)

        create_resp = await client.post(
            f"/api/v1/frames/{frame.id}/annotations",
            json={"canvas_width": 1280, "canvas_height": 720, "data": {"objects": []}},
            headers=auth_headers,
        )
        ann_id = create_resp.json()["data"]["id"]

        update_resp = await client.patch(
            f"/api/v1/annotations/{ann_id}",
            json={"data": {"objects": [{"id": "o1", "type": "text", "x": 10, "y": 10, "text": "hi"}]}},
            headers=auth_headers,
        )
        assert update_resp.status_code == 200
        assert update_resp.json()["data"]["version"] == 2

    async def test_delete_annotation(
        self, client: AsyncClient, db: AsyncSession, test_user, auth_headers: dict
    ):
        _, frame = await _seed_video_and_frame(db, test_user.id)
        create_resp = await client.post(
            f"/api/v1/frames/{frame.id}/annotations",
            json={"canvas_width": 1280, "canvas_height": 720, "data": {"objects": []}},
            headers=auth_headers,
        )
        ann_id = create_resp.json()["data"]["id"]

        del_resp = await client.delete(f"/api/v1/annotations/{ann_id}", headers=auth_headers)
        assert del_resp.status_code == 204

        get_resp = await client.get(f"/api/v1/annotations/{ann_id}", headers=auth_headers)
        assert get_resp.status_code == 404

    async def test_annotation_isolation_between_users(
        self, client: AsyncClient, db: AsyncSession, test_user, auth_headers: dict
    ):
        """User A cannot access User B's annotations."""
        from app.core.security import create_access_token, hash_password
        from app.models.user import User

        other_user = User(
            id=uuid.uuid4(),
            email="other@example.com",
            password_hash=hash_password("Password1"),
        )
        db.add(other_user)
        await db.flush()

        other_headers = {"Authorization": f"Bearer {create_access_token(str(other_user.id))}"}

        _, frame = await _seed_video_and_frame(db, test_user.id)

        # User A creates annotation
        create_resp = await client.post(
            f"/api/v1/frames/{frame.id}/annotations",
            json={"canvas_width": 1280, "canvas_height": 720, "data": {"objects": []}},
            headers=auth_headers,
        )
        ann_id = create_resp.json()["data"]["id"]

        # User B cannot access it
        resp = await client.get(f"/api/v1/annotations/{ann_id}", headers=other_headers)
        assert resp.status_code == 404
