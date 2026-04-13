from __future__ import annotations
"""app/api/v1/auth.py — Authentication endpoints."""
from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from app.dependencies import CurrentUser, DBSession
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UpdateMeRequest,
    UserResponse,
)
from app.schemas.base import APIResponse
from app.services.auth_service import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


def _token_response_with_cookie(tokens: TokenResponse) -> JSONResponse:
    """Return an APIResponse JSON body and set the refresh token as httpOnly cookie."""
    resp = JSONResponse(
        content=APIResponse.ok(tokens).model_dump(),
        status_code=200,
    )
    resp.set_cookie(
        key="clipnote_refresh",
        value=tokens.refresh_token,
        httponly=True,
        samesite="lax",
        secure=False,   # True in production
        max_age=7 * 24 * 3600,
        path="/",
    )
    return resp


@router.post("/register", response_model=APIResponse[TokenResponse], status_code=201)
async def register(payload: RegisterRequest, db: DBSession):
    tokens = await auth_service.register(db, payload)
    resp = _token_response_with_cookie(tokens)
    resp.status_code = 201
    return resp


@router.post("/login", response_model=APIResponse[TokenResponse])
async def login(payload: LoginRequest, db: DBSession):
    tokens = await auth_service.login(db, payload)
    return _token_response_with_cookie(tokens)


@router.get("/me", response_model=APIResponse[UserResponse])
async def me(current_user: CurrentUser):
    return APIResponse.ok(auth_service.get_user_response(current_user))


@router.post("/refresh", response_model=APIResponse[TokenResponse])
async def refresh(request: Request, db: DBSession):
    """
    Issue a new access token using the refresh token.

    Accepts either:
      - JSON body: {"refresh_token": "<token>"}
      - httpOnly cookie named 'clipnote_refresh' (set by login)

    Cookie is preferred (used by the Next.js middleware for silent refresh).
    Response also sets updated cookies if the original request used cookies.
    """
    from jose import JWTError
    from app.core.security import decode_token, create_access_token, create_refresh_token
    from app.models.user import User
    from sqlalchemy import select

    # Extract refresh token — cookie takes priority
    token: str | None = request.cookies.get("clipnote_refresh")

    if not token:
        try:
            body = await request.json()
            token = body.get("refresh_token")
        except Exception:
            pass

    if not token:
        from app.core.exceptions import AuthenticationError
        raise AuthenticationError("No refresh token provided.")

    try:
        payload = decode_token(token)
        if payload.get("type") != "refresh":
            raise JWTError("Wrong token type")
        user_id = payload.get("sub")
        if not user_id:
            raise JWTError("Missing subject")
    except JWTError:
        from app.core.exceptions import AuthenticationError
        raise AuthenticationError("Invalid or expired refresh token.")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        from app.core.exceptions import AuthenticationError
        raise AuthenticationError("User not found.")

    new_access  = create_access_token(str(user.id))
    new_refresh = create_refresh_token(str(user.id))

    data = TokenResponse(
        access_token=new_access,
        refresh_token=new_refresh,
        token_type="bearer",
    )

    response_data = APIResponse.ok(data)

    # If original request came via cookie, rotate the cookie too
    if request.cookies.get("clipnote_refresh"):
        is_prod = False  # set from settings in production
        resp = JSONResponse(content=response_data.model_dump())
        resp.set_cookie(
            "clipnote_refresh", new_refresh,
            httponly=True, samesite="lax",
            secure=is_prod, max_age=7 * 24 * 3600, path="/",
        )
        resp.set_cookie(
            "clipnote_access", new_access,
            httponly=False, samesite="lax",
            secure=is_prod, max_age=15 * 60, path="/",
        )
        return resp

    return response_data


@router.post("/logout", status_code=204, response_model=None)
async def logout(response: Response):
    """Clear auth cookies."""
    response.delete_cookie("clipnote_refresh")
    response.delete_cookie("clipnote_access")


@router.patch("/me", response_model=APIResponse[UserResponse])
async def update_me(payload: UpdateMeRequest, db: DBSession, current_user: CurrentUser):
    if payload.name is not None:
        current_user.name = payload.name
        await db.flush()
    return APIResponse.ok(auth_service.get_user_response(current_user))


@router.post("/change-password", status_code=204, response_model=None)
async def change_password(
    payload: ChangePasswordRequest, db: DBSession, current_user: CurrentUser
):
    from app.core.security import verify_password, hash_password
    from app.core.exceptions import AuthenticationError

    if not verify_password(payload.current_password, current_user.password_hash):
        raise AuthenticationError("Current password is incorrect.")
    current_user.password_hash = hash_password(payload.new_password)
    await db.flush()


@router.delete("/me", status_code=204, response_model=None)
async def delete_me(db: DBSession, current_user: CurrentUser):
    await db.delete(current_user)
    await db.flush()
