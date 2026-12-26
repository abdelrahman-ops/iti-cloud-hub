# Synchronization Engine Design

## 1. Source-of-Truth Ownership

| Domain | Source of Truth | Sync Direction |
|---|---|---|
| Weekly Schedule | Supervisor's Google Sheet | Read-only → CloudHub |
| Shared Problem Definitions | Supervisor's Google Sheet | Read-only → CloudHub |
| Course Files & Folders | Google Drive | Metadata Read-only → CloudHub |
| Personal Problem Progress & Notes | CloudHub PostgreSQL | CloudHub-owned |
| Bookmarks, Personas, Community | CloudHub PostgreSQL | CloudHub-owned |

## 2. Schedule Parsing & Change Detection

- **Header Auto-Detection & Custom Mapping**: `parseScheduleRows` scans the top 6 rows using configurable header aliases (`columnMapping` JSON on `ExternalIntegration`).
- **Merged-Cell Carry Forward**: Google Sheets API returns empty strings for merged cells below the first cell. `parseScheduleRows` carries forward `dayOfWeek` and `eventDate` from the previous row.
- **Idempotency**: `computeScheduleChecksum` computes a SHA-256 hash over normalized events. If the checksum matches the current `ScheduleVersion`, the sync records a `SUCCESS` no-op and sends **zero** duplicate notifications.
- **Change Detection**: When the checksum changes, `diffScheduleEvents` compares the previous version against the new events and records `ScheduleDiff` entries (`ADDED`, `MOVED_DAY`, `TIME_CHANGED`, `INSTRUCTOR_CHANGED`, `LOCATION_CHANGED`, `TITLE_CHANGED`, `CANCELLED`, `RESTORED`).

## 3. Problem Sync & Personal Progress Isolation

- Each problem is keyed by a deterministic `externalKey` (`<spreadsheetId>:<sheetName>:<problemNumber|title>`).
- Updates from Google Sheets overwrite only shared fields (`title`, `statement`, `deadlineAt`, `extraColumns`, etc.) and **never** touch `ProblemProgress`.
- Problems removed from the sheet are soft-archived (`isArchived = true`), preserving student history and notes.

## 4. Failure Safety

- If Google API returns an error or `parseScheduleRows` throws `MalformedSheetError`, `SyncService.recordFailure` logs a `SyncRun` (`FAILED`) and `SyncError`, updates `ExternalIntegration.lastError`, and **preserves the last valid `ScheduleVersion` and `lastSuccessAt` untouched**.
