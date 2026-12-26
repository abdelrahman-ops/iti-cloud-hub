# Known Issues & Pending External Configuration

## 1. External Google Credentials Required

- Live Google Sheets and Google Drive synchronization is **implemented in `packages/sync`**, but currently runs with `GOOGLE_AUTH_MODE=none` and placeholder IDs (`PLACEHOLDER_SCHEDULE_SHEET_ID`, `PLACEHOLDER_PROBLEMS_SHEET_ID`, `PLACEHOLDER_DRIVE_FOLDER_ID`) until you supply your ITI service account / OAuth2 credentials and share the target sheets/folders.
- As a result, live Google API responses have **not** been verified against the actual ITI spreadsheets yet; verification so far uses realistic test fixtures.

## 2. Anonymous Persona Cross-Device Persistence

- Because students do not register with email/password, browser cookie clearing or switching devices requires entering their `nickname` + one-time `recoveryCode`. If a student loses their recovery code, an Admin can inspect or manage accounts via `/api/v1/admin/users`.

## 3. Google Drive Embed Restrictions

- Some Google Drive files (such as files restricted to specific ITI organization accounts or non-previewable binary archives) cannot be rendered inside an `<iframe>` due to Google `X-Frame-Options` / permission policies. CloudHub detects these cases and displays a clear explanation with an **Open in Google Drive** button.
