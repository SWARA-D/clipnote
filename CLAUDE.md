# ClipNote — Claude Code Briefing

This file is read automatically by Claude Code on startup. It contains everything
needed to understand, fix, and run this project without additional context.

---

## What this project is

ClipNote is a full-stack video annotation platform with two independent repos:

```
clipnote-backend/    FastAPI + Celery + PostgreSQL + Redis + FFmpeg + S3
clipnote-frontend/   Next.js 14 (App Router) + Konva + Zustand + TanStack Query
```

The repos communicate over HTTP only. The backend exposes a REST API at port 8000.
The frontend runs at port 3000 and calls the API via Axios.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend framework | Next.js 14 (App Router), React 18, TypeScript |
| Frontend state | Zustand (editor), TanStack Query (server state) |
| Canvas drawing | react-konva (Konva.js) |
| Backend framework | FastAPI (Python 3.12) |
| ORM | SQLAlchemy 2.0 async + Alembic migrations |
| Auth | JWT (python-jose) — access 15 min, refresh 7 days |
| Task queue | Celery 5 with Redis broker, two queues: media + exports |
| Video processing | FFmpeg + ffprobe (pre-installed in Docker image) |
| Object storage | S3-compatible (MinIO locally, AWS S3 in production) |
| Database | PostgreSQL 16 |
| Cache / progress | Redis (also stores per-task progress as JSON) |

---

## Repository layout

### Backend

```
clipnote-backend/
├── app/
│   ├── main.py                    # FastAPI app factory, middleware, routers
│   ├── dependencies.py            # Depends() helpers: DBSession, CurrentUser
│   ├── api/v1/
│   │   ├── __init__.py            # Assembles v1_router
│   │   ├── auth.py                # /auth/register /login /refresh /logout /me
│   │   ├── videos.py              # /videos CRUD + upload + clips/frames sub-routes
│   │   ├── routers.py             # clips, frames, annotations, exports, tags routers
│   │   ├── library.py             # GET /library unified search + tag attach/detach
│   │   └── jobs.py                # GET /tasks/{id}/progress + enqueue helpers
│   ├── core/
│   │   ├── config.py              # Pydantic Settings (reads .env)
│   │   ├── database.py            # Async engine + session factory
│   │   ├── security.py            # JWT create/decode, bcrypt
│   │   └── exceptions.py         # HTTP exception classes + handlers
│   ├── models/                    # SQLAlchemy ORM (one file per entity)
│   ├── schemas/                   # Pydantic v2 request/response models
│   ├── services/
│   │   ├── auth_service.py        # register, login business logic
│   │   ├── video_service.py       # upload, list, get
│   │   ├── domain_services.py     # ClipService, FrameService, AnnotationService, ExportService
│   │   ├── ffmpeg_service.py      # ALL FFmpeg/ffprobe operations
│   │   └── storage_service.py     # S3 upload, download, presigned URLs
│   ├── workers/
│   │   ├── celery_app.py          # Celery config, two queues (media / exports)
│   │   ├── tasks.py               # 5 Celery tasks
│   │   ├── progress.py            # ProgressReporter → Redis
│   │   └── idempotency.py         # Redis lock + completion flag per task
│   └── middleware/
│       ├── logging.py             # structlog request logging
│       └── rate_limit.py          # Redis sliding-window rate limiter
├── migrations/
│   ├── env.py                     # Alembic env (uses psycopg2 sync URL)
│   └── versions/                  # EMPTY — must generate first migration
├── tests/
├── Dockerfile                     # python:3.12-slim + ffmpeg
├── docker-compose.yml             # api + worker-media + worker-exports + db + redis + minio
├── requirements.txt
├── .env.example                   # Copy to .env and fill in secrets
└── alembic.ini
```

### Frontend

```
clipnote-frontend/
├── src/
│   ├── middleware.ts               # Edge Middleware: route protection + silent refresh
│   ├── app/
│   │   ├── (auth)/login/          # Login page — uses useAuth().login()
│   │   ├── (auth)/register/       # Register page
│   │   └── (app)/                 # All protected routes
│   │       ├── layout.tsx         # App shell + client-side auth guard
│   │       ├── dashboard/         # Stats + recent videos
│   │       ├── videos/            # Video list, upload, detail, editor
│   │       │   └── [videoId]/editor/page.tsx  # MAIN EDITOR — video + annotate modes
│   │       ├── library/           # Unified library with tag filters
│   │       ├── exports/           # Export jobs with live progress bars
│   │       └── settings/          # Profile, password, logout, delete account
│   ├── components/
│   │   ├── annotation/            # AnnotationCanvas, Toolbar, LayerPanel, PropertiesPanel
│   │   ├── video/                 # VideoPlayer, Timeline, ClipCreationPanel
│   │   └── common/                # Navbar (+ StatusBadge, Skeleton, EmptyState), Sidebar
│   ├── store/
│   │   ├── editor-store.ts        # Zustand: playback, clip in/out, annotations, undo/redo, zoom
│   │   └── ui-store.ts            # Sidebar open/close
│   ├── hooks/
│   │   ├── use-auth.ts            # useAuth(): login/register/logout + 401 interceptor
│   │   ├── use-queries.ts         # All TanStack Query hooks
│   │   └── use-debounce.ts        # useDebounce + useKeyboard
│   ├── lib/
│   │   ├── api.ts                 # Typed Axios client — all API modules
│   │   └── utils.ts               # cn, formatTime, formatRelativeDate, generateId
│   └── types/index.ts             # All TypeScript interfaces
├── package.json
├── next.config.js
├── tailwind.config.ts
└── .env.example
```

---

## Known bugs that MUST be fixed before the app runs

These are the critical issues. Fix them in order.

### BUG 1 — Database migrations are missing (app won't start)

`migrations/versions/` is empty. No tables exist. Fix:

```bash
cd clipnote-backend
docker compose up -d db redis
docker compose run --rm api alembic revision --autogenerate -m "initial"
docker compose run --rm api alembic upgrade head
```

### BUG 2 — MinIO bucket doesn't exist (uploads will fail with 500)

After `docker compose up`, create the bucket:

```bash
# Option A: via mc (MinIO client)
docker compose run --rm minio mc alias set local http://minio:9000 minioadmin minioadmin
docker compose run --rm minio mc mb local/clipnote-media

# Option B: visit http://localhost:9001, login minioadmin/minioadmin, create bucket "clipnote-media"
```

### BUG 3 — .env secrets are placeholder values

`APP_SECRET_KEY` and `JWT_SECRET_KEY` in `.env.example` say "change-me". Generate real ones:

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
# Run twice — one for APP_SECRET_KEY, one for JWT_SECRET_KEY
```

### BUG 4 — Three auth endpoints are referenced but not implemented

The settings page (`/settings`) calls these routes which don't exist in `app/api/v1/auth.py`:

- `PATCH /api/v1/auth/me` — update profile name
- `DELETE /api/v1/auth/me` — delete account
- `POST /api/v1/auth/change-password` — change password

Add them to `app/api/v1/auth.py`. Pattern to follow: the existing `/me` GET route.

```python
# Schema needed (add to app/schemas/auth.py):
class UpdateMeRequest(BaseModel):
    name: str | None = None

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)

# Routes to add to app/api/v1/auth.py:
@router.patch("/me", response_model=APIResponse[UserResponse])
async def update_me(payload: UpdateMeRequest, db: DBSession, current_user: CurrentUser):
    if payload.name is not None:
        current_user.name = payload.name
        await db.flush()
    return APIResponse.ok(auth_service.get_user_response(current_user))

@router.post("/change-password", status_code=204)
async def change_password(payload: ChangePasswordRequest, db: DBSession, current_user: CurrentUser):
    from app.core.security import verify_password, hash_password
    from app.core.exceptions import UnauthorizedError
    if not verify_password(payload.current_password, current_user.password_hash):
        raise UnauthorizedError("Current password is incorrect.")
    current_user.password_hash = hash_password(payload.new_password)
    await db.flush()

@router.delete("/me", status_code=204)
async def delete_me(db: DBSession, current_user: CurrentUser):
    await db.delete(current_user)
    await db.flush()
```

### BUG 5 — Refresh token not set as httpOnly cookie on login

`src/hooks/use-auth.ts` stores the refresh token in localStorage. The Edge Middleware in
`src/middleware.ts` reads it from a cookie named `clipnote_refresh`. These don't match —
silent refresh never works.

**Fix A (backend):** In `app/api/v1/auth.py`, modify the login and register endpoints
to set a `Set-Cookie: clipnote_refresh=<token>; HttpOnly; SameSite=Lax` header in the
response in addition to returning it in the JSON body.

**Fix B (frontend):** In `src/hooks/use-auth.ts`, the `login` and `register` functions
currently call `storeTokens(data.access_token)` — this is correct. Remove the line that
stores `refresh_token` in localStorage. The cookie is set by the server.

The simplest fix is Fix A only. Add this to the login and register response:

```python
# In auth.py login/register handlers, return a JSONResponse with Set-Cookie:
from fastapi.responses import JSONResponse

response = JSONResponse(content=APIResponse.ok(tokens).model_dump())
response.set_cookie(
    key="clipnote_refresh",
    value=tokens.refresh_token,
    httponly=True,
    samesite="lax",
    secure=False,  # True in production
    max_age=7 * 24 * 3600,
    path="/",
)
return response
```

### BUG 6 — GET /exports list endpoint missing from API response model

`app/api/v1/routers.py` has `GET /exports` returning `list[ExportResponse]` but
`ExportResponse` in `app/schemas/domain.py` may not include `task_id`. Check and add it:

```python
# In app/schemas/domain.py ExportResponse:
class ExportResponse(BaseModel):
    ...
    task_id: str | None = None  # Add this field if missing
```

---

## How to start everything locally

```bash
# 1. Backend
cd clipnote-backend
cp .env.example .env
# Edit .env: set APP_SECRET_KEY, JWT_SECRET_KEY, and S3_ENDPOINT_URL=http://minio:9000

docker compose up --build
# Wait for "Application startup complete" in the api logs

# In a second terminal — run once:
docker compose exec api alembic revision --autogenerate -m "initial"
docker compose exec api alembic upgrade head

# Create MinIO bucket — run once:
# Go to http://localhost:9001, login minioadmin/minioadmin, create bucket "clipnote-media"

# Verify:
curl http://localhost:8000/health
# {"status":"ok","env":"development"}

# 2. Frontend (separate terminal)
cd clipnote-frontend
cp .env.example .env.local
# .env.local contents: NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1

npm install
npm run dev
# Open http://localhost:3000
```

---

## API design conventions

All responses use an envelope:
```json
{ "data": <payload>, "error": null, "meta": { "page": 1, "limit": 24, "total": 142 } }
```

All routes require `Authorization: Bearer <access_token>` except `/auth/register` and `/auth/login`.

Auth flow:
1. POST /auth/login → receive access_token (15 min) + refresh cookie (7 days)
2. Axios attaches Bearer token to every request (from localStorage via interceptor in api.ts)
3. On 401 → use-auth.ts interceptor calls POST /auth/refresh (sends cookie) → retries
4. Edge Middleware does the same thing server-side for protected page navigation

---

## Celery task architecture

Two queues, each with its own worker container:

| Queue | Tasks | Concurrency |
|---|---|---|
| media | process_video, generate_clip, extract_frame | 2 workers |
| exports | render_export_frame, render_export_clip | 2 workers |

Task safety: every task holds a Redis `ExecutionLock` (SET NX, expires on TTL) and writes a
`CompletionFlag` on success. Duplicate enqueues silently no-op.

Progress: every task writes `{"pct": 0-100, "step": "...", "error": null}` to
`progress:{task_id}` in Redis. The frontend polls `GET /tasks/{task_id}/progress` every 1.5s.

---

## Annotation data format

Annotations are stored as JSONB in `annotations.data`:

```json
{
  "objects": [
    { "id": "uuid", "type": "rectangle", "x": 100, "y": 80, "width": 320, "height": 200,
      "stroke": "#ef4444", "strokeWidth": 2, "fill": "rgba(239,68,68,0.08)", "label": "Car",
      "visible": true, "locked": false, "zIndex": 0 },
    { "id": "uuid", "type": "polygon", "points": [100,100,200,50,300,100,250,200,150,200],
      "stroke": "#22c55e", "strokeWidth": 2, "fill": "rgba(34,197,94,0.1)", "closed": true,
      "visible": true, "locked": false, "zIndex": 1 },
    { "id": "uuid", "type": "arrow", "points": [50,50,300,300],
      "stroke": "#f59e0b", "strokeWidth": 3, "pointerLength": 14, "pointerWidth": 10,
      "visible": true, "locked": false, "zIndex": 2 },
    { "id": "uuid", "type": "text", "x": 100, "y": 50, "text": "Hello",
      "fontSize": 18, "fill": "#ffffff", "fontStyle": "bold",
      "visible": true, "locked": false, "zIndex": 3 },
    { "id": "uuid", "type": "blur", "x": 200, "y": 100, "width": 150, "height": 100,
      "blurRadius": 18, "visible": true, "locked": false, "zIndex": 4 }
  ]
}
```

On export: rectangles/polygons/arrows/text are composited by Pillow onto the frame PNG.
Blur regions are applied natively by FFmpeg's `avgblur` filter (no Pillow needed).

---

## S3 key structure

```
videos/{user_id}/{video_id}/original.mp4
videos/{user_id}/{video_id}/proxy.mp4
videos/{user_id}/{video_id}/thumb.jpg
videos/{user_id}/{video_id}/sprite.jpg
clips/{user_id}/{clip_id}/clip.mp4
clips/{user_id}/{clip_id}/thumb.jpg
frames/{user_id}/{frame_id}/frame.png
exports/{user_id}/{export_id}/export.{png|mp4}
```

All URLs served via presigned S3 URLs (1-hour expiry). Never expose raw S3 keys to the client.

---

## What's NOT implemented yet (lower priority — fix bugs above first)

- Pagination UI: backend returns `meta.has_next` but library/videos pages have no "Load more" button
- Video detail page clips list: stub, doesn't call GET /videos/{id}/clips
- Polygon preview line: vertices accumulate correctly but no live cursor line between clicks
- Shape label rendering: `label` field on rectangles is stored but not drawn on canvas
- Error boundary pages: no `error.tsx` files, crashes show white screen
- Projects/folders UI: DB schema has projects table and videos.project_id but no API or pages
- Waveform: video_assets has SPRITE_SHEET type but no waveform generation or display
- Email verification on register
- COCO/YOLO export format

---

## Environment variables reference

```bash
# Backend (.env)
APP_ENV=development
APP_SECRET_KEY=<random 32+ char hex>
JWT_SECRET_KEY=<different random 32+ char hex>
DATABASE_URL=postgresql+asyncpg://clipnote:clipnote@db:5432/clipnote
CELERY_BROKER_URL=redis://redis:6379/0
CELERY_RESULT_BACKEND=redis://redis:6379/1
S3_BUCKET_NAME=clipnote-media
S3_ENDPOINT_URL=http://minio:9000   # local only; empty for real AWS
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
FFMPEG_PATH=/usr/bin/ffmpeg
FFPROBE_PATH=/usr/bin/ffprobe

# Frontend (.env.local)
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
```

---

## Useful commands

```bash
# Backend
docker compose up --build           # start everything
docker compose logs -f api          # tail API logs
docker compose logs -f worker-media # tail FFmpeg worker logs
docker compose exec api pytest      # run tests
docker compose exec api alembic upgrade head   # apply migrations
docker compose down -v              # stop + wipe volumes (deletes DB data)

# Frontend
npm run dev         # development server (port 3000)
npm run build       # production build
npm run type-check  # TypeScript check only
```

---

## Key design decisions to preserve

1. **Never import async SQLAlchemy in Celery tasks** — workers use a separate sync
   psycopg2 engine (`_sync_engine` in tasks.py). The FastAPI app uses asyncpg.

2. **All media operations in workers, never in the API request** — API enqueues,
   returns 202 Accepted, worker does the FFmpeg work and updates the DB row.

3. **`objects` array is the single source of truth** — Konva nodes are derived from it,
   they hold no independent state. All mutations go through the Zustand store.

4. **`pushHistory()` fires before mutations, not during** — in-progress draws don't
   pollute the undo stack. Only the final mouseup/transform-end pushes history.

5. **API response envelope** — every response is `APIResponse[T]`. Never return raw
   model instances. All error codes are in `error.code` not HTTP status text.
