# Architecture Overview

CloudHub is structured as a pnpm monorepo with two independently runnable and deployable applications in the root directory (`client/` and `server/`), supported by shared workspace packages (`packages/*`) and a PostgreSQL database managed by Prisma (`prisma/`).

## 1. Frontend (`client/`)

- **Framework**: Next.js 15 App Router with React 19 and strict TypeScript.
- **Mobile-First Layout**: Built around a 5-tab mobile bottom navigation bar (`Home`, `Schedule`, `Problems`, `Library`, `More`), bottom-sheet drawers for quick actions, and a responsive desktop left rail on `md+` screens.
- **API Proxy**: `client/next.config.ts` rewrites `/api/v1/:path*` to `API_INTERNAL_URL`, allowing `HttpOnly` session cookies to flow cleanly without cross-origin cookie issues.
- **State**: TanStack Query manages server state, caching, and invalidation.

## 2. Backend (`server/`)

- **API Server (`server/src/index.ts`)**: Fastify 5 REST API mounted under `/api/v1` with OpenAPI/Swagger UI at `/docs`.
- **Security**:
  - `HttpOnly` cookie sessions (`cloudhub_session`) hashed with SHA-256 in PostgreSQL.
  - CSRF `Origin` header validation on mutating requests.
  - Server-side RBAC (`VISITOR`, `MEMBER`, `MODERATOR`, `ADMIN`).
  - Rate limiting, Helmet security headers, and Pino log redaction.
- **Background Worker (`server/src/worker.ts`)**: Standalone Node.js process that polls Google Sheets and Google Drive on configurable intervals—increasing schedule polling frequency on Wednesdays and Thursdays—and dispatches due personal reminders without requiring Redis.

## 3. Shared Packages (`packages/*`)

- `@cloudhub/shared`: Domain types, API response envelope (`ApiSuccess` / `ApiError`), avatar/title presets, default column mappings, and safe URL validation.
- `@cloudhub/validation`: Zod schemas shared between server validation and client forms.
- `@cloudhub/config`: Zod-validated environment loader and Google credential status checker.
- `@cloudhub/sync`: Google Auth client, Sheets/Drive readers, configurable parsers, checksum/diff engine, transactional `SyncService`, and test fixtures.

## 4. Database (`prisma/schema.prisma`)

PostgreSQL stores relational state across:
- Identity & Sessions (`User`, `Session`, `UserAchievement`)
- Sync Engine (`ExternalIntegration`, `SyncRun`, `SyncError`)
- Schedule (`ScheduleVersion`, `ScheduleEvent`, `ScheduleDiff`)
- Problems (`ProblemSet`, `Problem`, `ProblemProgress`, `ProblemHelpRequest`)
- Library (`Resource`, `Bookmark`)
- Cohort (`Exam`, `PersonalReminder`, `Announcement`, `Notification`, `NotificationPreference`, `BusRoute`, `BusConfirmation`, `CommunityPost`, `Comment`, `Report`, `CommandEntry`)
