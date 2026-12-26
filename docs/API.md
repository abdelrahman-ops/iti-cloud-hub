# CloudHub REST API Reference

Base URL: `/api/v1`  
Interactive OpenAPI / Swagger UI: `/docs` (JSON spec at `/docs/json`)

## Response Envelope

Success:
```json
{ "ok": true, "data": { ... } }
```

Error:
```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "Human readable message" } }
```

## Authentication & Authorization

- Sessions use an `HttpOnly` cookie (`cloudhub_session`). The server hashes the token with SHA-256 and looks up `Session` + `User` in PostgreSQL.
- Roles: `VISITOR` (unauthenticated), `MEMBER`, `MODERATOR`, `ADMIN`.
- Mutating requests with an `Origin` header are checked against `CORS_ORIGINS` for CSRF protection.

## Endpoints Summary

### Health & Auth
- `GET /api/v1/health` — Database & integration health check
- `GET /api/v1/auth/me` — Current persona & unread notification count
- `POST /api/v1/auth/persona` — Create persona + receive one-time recovery code
- `POST /api/v1/auth/recover` — Restore persona via `nickname` + `recoveryCode`
- `POST /api/v1/auth/logout` — Destroy current session
- `POST /api/v1/auth/elevate` — Elevate authenticated user to `ADMIN` using `ADMIN_BOOTSTRAP_SECRET`

### Home & Users
- `GET /api/v1/home` — Track Home payload (today's schedule, next class, exams, announcements, resources, digest, personal progress)
- `PATCH /api/v1/users/me` — Update profile & `isPublic` flag (Auth)
- `GET /api/v1/users/me/stats` — Personal progress, bookmarks, achievements (Auth)
- `GET /api/v1/users/:nickname` — Public profile view (only if `isPublic: true`)

### Schedule
- `GET /api/v1/schedule/current` — Current schedule version, events, diffs, and integration status
- `GET /api/v1/schedule/versions` — Historical schedule versions
- `GET /api/v1/schedule/versions/:id` — Specific historical schedule snapshot
- `GET /api/v1/schedule/changes` — Latest detected schedule diffs
- `GET /api/v1/schedule/export.ics` — RFC 5545 iCalendar export

### Problems & Personal Progress
- `GET /api/v1/problems` — Shared problems + current user's isolated progress
- `GET /api/v1/problems/stats` — Personal completion stats (Auth)
- `GET /api/v1/problems/:id` — Problem details, extra columns, personal progress, help requests
- `PUT /api/v1/problems/:id/progress` — Update personal status/notes/solutionUrl (Auth, user-scoped)
- `POST /api/v1/problems/:id/help` — Post cohort help request (Auth)
- `PATCH /api/v1/problems/help/:helpId/resolve` — Resolve help request (Author or Mod/Admin)

### Resources & Bookmarks
- `GET /api/v1/resources` — Drive & external resources with search/subject/bookmark filters
- `GET /api/v1/resources/:id` — Single resource details
- `POST /api/v1/resources` — Add external resource (Mod/Admin)
- `POST /api/v1/resources/:id/report-broken` — Report broken link (Auth)
- `GET /api/v1/bookmarks` / `POST /api/v1/bookmarks/:resourceId` / `DELETE /api/v1/bookmarks/:resourceId` (Auth)

### Exams, Announcements, Notifications, Bus, Community, Commands, Reports, Integrations
- `GET /api/v1/exams` | `POST /api/v1/exams` (Mod/Admin) | `POST /api/v1/exams/:id/reminders` (Auth)
- `GET /api/v1/announcements` | `POST /api/v1/announcements` (Auth; verification enforced by role) | `PATCH /api/v1/announcements/:id/confirm` (Mod/Admin)
- `GET /api/v1/notifications` | `PATCH /api/v1/notifications/:id/read` | `POST /api/v1/notifications/read-all` | `GET/PATCH /api/v1/notifications/preferences` (Auth)
- `GET /api/v1/bus/routes` | `POST /api/v1/bus/routes` (Mod/Admin) | `POST /api/v1/bus/routes/:id/confirmations` (Auth)
- `GET /api/v1/community/posts` | `GET /api/v1/community/posts/:id` | `POST /api/v1/community/posts` (Auth) | `POST /api/v1/community/posts/:id/comments` (Auth) | `PATCH /api/v1/community/posts/:id/hide` (Mod/Admin)
- `GET /api/v1/commands` | `POST /api/v1/commands` (Mod/Admin)
- `POST /api/v1/reports` (Auth) | `GET /api/v1/reports` (Mod/Admin) | `PATCH /api/v1/reports/:id` (Mod/Admin)
- `GET /api/v1/integrations/status` | `GET /api/v1/integrations/runs` (Mod/Admin) | `POST /api/v1/integrations/sync/:key` (Mod/Admin) | `PATCH /api/v1/integrations/:key/mapping` (Admin)
