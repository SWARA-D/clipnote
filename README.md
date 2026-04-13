# ClipNote

Video annotation platform. Annotate frames, set time ranges, export clips.

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (includes Docker Compose)
- [Node.js 18+](https://nodejs.org/) (for the frontend)
- Git

---

## Quick Start

### 1. Clone & enter the repo

```bash
git clone <your-repo-url>
cd clipnote
```

### 2. Set up backend environment

```bash
cd clipnote-backend
cp .env.example .env
```

Open `.env` and set real secret keys (generate with the command below):

```bash
# Run twice — once for APP_SECRET_KEY, once for JWT_SECRET_KEY
python3 -c "import secrets; print(secrets.token_hex(32))"
```

Also set the MinIO S3 values in `.env`:

```env
S3_ENDPOINT_URL=http://minio:9000
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
S3_BUCKET_NAME=clipnote-media
DATABASE_URL=postgresql+asyncpg://clipnote:clipnote@db:5432/clipnote
CELERY_BROKER_URL=redis://redis:6379/0
CELERY_RESULT_BACKEND=redis://redis:6379/1
```

### 3. Start the backend stack

```bash
# From clipnote-backend/
docker compose up --build -d
```

This starts: **API** (port 8000), **Celery workers** (media + exports), **PostgreSQL**, **Redis**, **MinIO**.

### 4. Run database migrations (first time only)

```bash
docker compose exec api alembic revision --autogenerate -m "initial"
docker compose exec api alembic upgrade head
```

### 5. Create the MinIO bucket (first time only)

**Option A — browser:**
Go to http://localhost:9001 → login `minioadmin` / `minioadmin` → create bucket `clipnote-media`

**Option B — CLI:**

```bash
docker compose exec minio mc alias set local http://localhost:9000 minioadmin minioadmin
docker compose exec minio mc mb local/clipnote-media
```

### 6. Verify the backend is healthy

```bash
curl http://localhost:8000/health
# Expected: {"status":"ok","env":"development"}
```

### 7. Set up & run the frontend

```bash
cd ../clipnote-frontend
cp .env.example .env.local
# .env.local already has: NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1

npm install
npm run dev
```

Open **http://localhost:3000**

---

## Docker Commands Reference

### Start everything

```bash
cd clipnote-backend
docker compose up --build -d        # build images and start in background
docker compose up -d                # start without rebuilding (subsequent runs)
```

### Stop everything

```bash
docker compose down                 # stop containers, keep volumes (data preserved)
docker compose down -v              # stop + delete all volumes (wipes database & storage)
```

### View logs

```bash
docker compose logs -f              # all services
docker compose logs -f api          # API only
docker compose logs -f worker-media # FFmpeg worker
docker compose logs -f worker-exports
docker compose logs -f db
```

### Restart a single service

```bash
docker compose restart api
docker compose restart worker-media
```

### Rebuild after code changes (backend)

```bash
docker compose up --build -d api
```

### Run a one-off command inside a container

```bash
docker compose exec api bash                        # open shell in API container
docker compose exec api alembic upgrade head        # apply new migrations
docker compose exec api pytest                      # run tests
docker compose exec api alembic revision --autogenerate -m "your message"
```

### Check container status

```bash
docker compose ps
```

---

## Service URLs

| Service        | URL                          | Credentials              |
|----------------|------------------------------|--------------------------|
| Frontend       | http://localhost:3000        | —                        |
| Backend API    | http://localhost:8000        | —                        |
| API Docs       | http://localhost:8000/docs   | —                        |
| MinIO Console  | http://localhost:9001        | minioadmin / minioadmin  |
| PostgreSQL     | localhost:5432               | clipnote / clipnote      |
| Redis          | localhost:6379               | —                        |

---

## Resetting everything

```bash
cd clipnote-backend
docker compose down -v          # removes all containers + volumes
docker compose up --build -d    # fresh start
docker compose exec api alembic revision --autogenerate -m "initial"
docker compose exec api alembic upgrade head
# Re-create the MinIO bucket (see step 5 above)
```

---

## Frontend development (without Docker)

The frontend is a Next.js app and runs outside Docker.

```bash
cd clipnote-frontend
npm install
npm run dev          # http://localhost:3000
npm run build        # production build
npm run type-check   # TypeScript check
```

To kill a stuck dev server on Windows:

```bat
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```
