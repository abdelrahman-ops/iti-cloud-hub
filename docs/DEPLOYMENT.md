# Deployment Guide

CloudHub is designed as two independently deployable applications (`client/` and `server/`) plus a lightweight background worker (`server/dist/worker.js`) and a managed PostgreSQL database.

## Recommended Production Topology

| Component | Recommended Host | Estimated Cost | Notes |
|---|---|---|---|
| **Frontend (`client/`)** | Vercel | Free / \$20/mo | Zero-config Next.js 15 hosting, global edge CDN, set `API_INTERNAL_URL` to your API URL |
| **API Server (`server/`)** | Render / Railway / Fly.io | \$5–\$7/mo | Runs `node server/dist/index.js`, health check at `/api/v1/health` |
| **Background Worker** | Render / Railway Worker | \$5/mo | Runs `node server/dist/worker.js` using the same `server/Dockerfile` |
| **Database** | Neon / Supabase / Railway Postgres | Free – \$15/mo | PostgreSQL 16 with automated backups |

## Required Production Environment Variables

- `NODE_ENV=production`
- `DATABASE_URL` — PostgreSQL connection string
- `SESSION_SECRET` — Random 32+ byte secret
- `SESSION_COOKIE_SECURE=true`
- `CORS_ORIGINS` — Comma-separated HTTPS frontend URL(s)
- `API_INTERNAL_URL` (on `client/`) — Backend base URL (e.g. `https://api.cloudhub.example.com`)
- `GOOGLE_AUTH_MODE` (`service_account` or `oauth2`) + credentials + `GOOGLE_SCHEDULE_SHEET_ID`, `GOOGLE_PROBLEMS_SHEET_ID`, `GOOGLE_DRIVE_FOLDER_ID`

## Database Migrations

Before starting the production server:
```bash
npx prisma migrate deploy
```

## Docker Build & Run

Dockerfiles are provided at `server/Dockerfile` and `client/Dockerfile`, and `docker-compose.yml` supports running the full stack locally with:
```bash
docker compose --profile full up --build
```
