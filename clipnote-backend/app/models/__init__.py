"""
app/models/__init__.py
----------------------
Imports all ORM models so Alembic autogenerate can discover them.
"""

from app.models.tag_project_export import Export, ExportStatus, ExportType, Project, Tag  # noqa: F401
from app.models.clip import Clip, ClipTag  # noqa: F401
from app.models.annotation import Annotation  # noqa: F401
from app.models.frame import Frame  # noqa: F401
from app.models.user import User  # noqa: F401
from app.models.video import Video, VideoAsset, VideoTag  # noqa: F401
