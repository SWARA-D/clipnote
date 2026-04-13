"""
app/core/exceptions.py
----------------------
Domain-specific exception hierarchy + FastAPI exception handlers.
Keeps error logic out of routers and services.
"""

from __future__ import annotations

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse


# ── Base ──────────────────────────────────────────────────────────────────────
class AppError(Exception):
    """Base for all application errors."""

    status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR
    error_code: str = "internal_error"

    def __init__(self, message: str = "An unexpected error occurred.") -> None:
        self.message = message
        super().__init__(message)


# ── 400-range ─────────────────────────────────────────────────────────────────
class BadRequestError(AppError):
    status_code = status.HTTP_400_BAD_REQUEST
    error_code = "bad_request"


class ValidationError(AppError):
    status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
    error_code = "validation_error"


class AuthenticationError(AppError):
    status_code = status.HTTP_401_UNAUTHORIZED
    error_code = "authentication_error"


class ForbiddenError(AppError):
    status_code = status.HTTP_403_FORBIDDEN
    error_code = "forbidden"


class NotFoundError(AppError):
    status_code = status.HTTP_404_NOT_FOUND
    error_code = "not_found"


class ConflictError(AppError):
    status_code = status.HTTP_409_CONFLICT
    error_code = "conflict"


class FileTooLargeError(AppError):
    status_code = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    error_code = "file_too_large"


class UnsupportedMediaTypeError(AppError):
    status_code = status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
    error_code = "unsupported_media_type"


# ── 500-range ─────────────────────────────────────────────────────────────────
class StorageError(AppError):
    status_code = status.HTTP_502_BAD_GATEWAY
    error_code = "storage_error"


class ProcessingError(AppError):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    error_code = "processing_error"


# ── Response helpers ──────────────────────────────────────────────────────────
def _error_response(status_code: int, error_code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"data": None, "error": {"code": error_code, "message": message}},
    )


# ── Handler registration ──────────────────────────────────────────────────────
def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        return _error_response(exc.status_code, exc.error_code, exc.message)

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
        # Never leak internal details in production
        from app.core.config import get_settings
        settings = get_settings()
        msg = str(exc) if settings.app_debug else "An unexpected error occurred."
        return _error_response(500, "internal_error", msg)
