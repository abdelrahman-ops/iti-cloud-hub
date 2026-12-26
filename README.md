# CloudHub

> **Everything your track needs. One place.**

CloudHub is a mobile-first, Google Sheets and Google Drive integrated community platform built for the **ITI Cloud Platform Development** track. Instead of forcing students or supervisors to abandon existing Google Sheets and Google Drive folders, CloudHub automatically synchronizes them into a fast, cohesive developer-focused experience.

## Features

- **Automated Weekly Schedule Sync**: Reads the supervisor's Google Sheet, carries forward merged cells, detects added/moved/time-changed/instructor-changed/cancelled sessions (especially around Wednesday/Thursday updates), preserves version history, and exports `.ics`.
- **Shared Problem Sets + Independent Personal Progress**: Synchronizes supervisor problem-solving sheets while keeping each student's personal status (`Not Started`, `In Progress`, `Solved`, `Need Help`, `Reviewed`), private notes, and GitHub solution links strictly isolated per user.
- **Google Drive Materials Library**: Indexes Drive folders with search, subject filters, bookmarks, an integrated full-screen mobile previewer, and graceful fallbacks to *Open in Google Drive* when permissions restrict embedding.
- **Track Home & Digest**: Live "Next Class" hero, today's timeline, personal progress ring, and "What Did I Miss?" change digest.
- **Lightweight Developer Personas**: Instant nickname + avatar + title onboarding with secure `HttpOnly` session cookies and one-time recovery codes.
- **Cohort Modules**: Announcements (with strict `Official` / `Moderator Confirmed` / `Community Report` trust separation), Exams & Deadlines with personal reminders, Command Vault, Bus Information, and Community Q&A.

## Repository Structure

```text
ITI-CLoud-Hub/
├── client/                 # Next.js 15 App Router mobile-first frontend
├── server/                 # Everything backend: Fastify API, worker, Google sync, Prisma, & tests
│   ├── src/                # API routes, background worker, config, & Google sync engine
│   ├── prisma/             # PostgreSQL schema, migrations, and seed script
│   └── tests/              # Unit & PostgreSQL integration tests
├── packages/
│   ├── shared/             # Shared TypeScript types, presets, and safe URL helpers
│   └── validation/         # Shared Zod schemas
└── docs/                   # Architecture, Google setup, Sync design, API, Testing, Deployment
```

## Tech Stack

- **Frontend (`client/`)**: Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS, TanStack Query, Lucide Icons, Zod.
- **Backend (`server/`)**: Node.js 22+, TypeScript (strict), Fastify 5, Pino, Swagger/OpenAPI, `@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit`.
- **Database**: PostgreSQL 16 + Prisma ORM 6.6.0.
- **Google Integration**: Official `googleapis` SDK (`spreadsheets.readonly`, `drive.readonly`).

## Local Development

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL:
   ```bash
   docker compose up -d postgres
   ```
3. Install dependencies, run migrations, and seed sample data:
   ```bash
   pnpm install
   npx prisma generate
   npx prisma migrate dev
   pnpm db:seed
   ```
4. Start the backend API, background worker, and frontend in separate terminals:
   ```bash
   pnpm dev:server
   pnpm dev:worker
   pnpm dev:client
   ```
   - Frontend: `http://localhost:3000`
   - Backend API: `http://localhost:4000/api/v1/health`
   - OpenAPI Docs: `http://localhost:4000/docs`

## Testing & Verification

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

See [docs/GOOGLE_INTEGRATION.md](docs/GOOGLE_INTEGRATION.md) for connecting your live ITI Google Sheets and Google Drive folder, and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production hosting.
