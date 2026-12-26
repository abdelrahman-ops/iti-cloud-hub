# Testing Strategy & Verification

## Test Suites

1. **Unit Tests (`tests/unit/*.test.ts`)**
   - `tests/unit/sync.test.ts`: Schedule parsing with merged-cell carry-forward, custom column mappings, `MalformedSheetError` handling, idempotent checksums, fine-grained schedule diff detection (`ADDED`, `MOVED_DAY`, `TIME_CHANGED`, `INSTRUCTOR_CHANGED`, `CANCELLED`), problem parsing with extra columns, and Drive embed classification (`EMBEDDABLE` vs `RESTRICTED`).
   - `tests/unit/validation.test.ts`: URL sanitization (`javascript:` / `data:` rejection), persona validation, and progress schema validation.

2. **Integration Tests (`tests/integration/api.test.ts`)**
   - Runs against a real PostgreSQL instance and Fastify's `app.inject()`.
   - Verifies persona creation, RBAC 403 enforcement, announcement verification tier enforcement, problem sync V1 -> V2 preserving two separate students' independent progress, schedule sync V1 -> V2 diff + notification creation, malformed sync failure safety preserving valid schedule data, and Drive metadata sync.

## Commands

```bash
pnpm test:unit
pnpm test:integration
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

## Known Testing Limitations

- Google Sheets and Google Drive synchronization tests run against controlled fixtures (`FIXTURE_SCHEDULE_V1/V2`, `FIXTURE_PROBLEMS_V1/V2`, `FIXTURE_DRIVE_FILES`) rather than live ITI Google workspaces until production Google credentials and Sheet/Folder IDs are supplied.
