# Google Sheets & Google Drive Integration Guide

CloudHub treats Google Sheets and Google Drive as the **read-only source of truth** maintained by the ITI supervisor and instructors. CloudHub never overwrites or modifies the original spreadsheets or Drive files.

## 1. Create a Google Cloud Project & Enable APIs

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. `iti-cloudhub`).
2. Navigate to **APIs & Services → Library** and enable:
   - **Google Sheets API**
   - **Google Drive API**

## 2. Choose an Authentication Method

### Option A: Service Account (Recommended)

1. Go to **APIs & Services → Credentials → Create Credentials → Service Account**.
2. Create a JSON key for the service account and keep it **strictly on the backend**.
3. Copy the service account email (e.g. `cloudhub-sync@iti-cloudhub.iam.gserviceaccount.com`).
4. Open the supervisor's **Weekly Schedule Google Sheet**, **Problem-Solving Google Sheet**, and **Course Materials Google Drive Folder**, click **Share**, and grant **Viewer** (read-only) access to the service account email.
5. Set in `.env`:
   ```env
   GOOGLE_AUTH_MODE=service_account
   GOOGLE_SERVICE_ACCOUNT_KEY_FILE=/path/to/service-account.json
   # Or inline JSON string:
   # GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
   ```

### Option B: OAuth 2.0 Refresh Token

If your Google Workspace organization blocks service account sharing, configure an OAuth 2.0 Client ID with read-only scopes:
- `https://www.googleapis.com/auth/spreadsheets.readonly`
- `https://www.googleapis.com/auth/drive.readonly`

Set in `.env`:
```env
GOOGLE_AUTH_MODE=oauth2
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REFRESH_TOKEN=...
```

## 3. Configure Source IDs

Copy the IDs from the Google URLs:
- **Spreadsheet ID**: `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`
- **Drive Folder ID**: `https://drive.google.com/drive/folders/<FOLDER_ID>`

Set in `.env`:
```env
GOOGLE_SCHEDULE_SHEET_ID=<your-schedule-sheet-id>
GOOGLE_SCHEDULE_SHEET_TAB=
GOOGLE_PROBLEMS_SHEET_ID=<your-problems-sheet-id>
GOOGLE_PROBLEMS_SHEET_TAB=
GOOGLE_DRIVE_FOLDER_ID=<your-drive-folder-id>
```
Leave `*_TAB` empty to automatically read the first tab in the spreadsheet.

## 4. Synchronization Intervals (Wed/Thu Peak Mode)

The background worker (`server/src/worker.ts`) uses `SYNC_TIMEZONE=Africa/Cairo` by default:
- **Wednesday & Thursday**: Schedule checks run every `SCHEDULE_SYNC_PEAK_MINUTES` (default `15` min).
- **Other days**: Schedule checks run every `SCHEDULE_SYNC_NORMAL_MINUTES` (default `60` min).
- **Problems**: Every `PROBLEMS_SYNC_MINUTES` (default `60` min).
- **Drive Library**: Every `DRIVE_SYNC_MINUTES` (default `120` min).

Admins and Moderators can also trigger an immediate sync from `/schedule` or `/admin/sync`.

## 5. Troubleshooting

- **`AWAITING_CREDENTIALS`**: `GOOGLE_AUTH_MODE` is `none` or the Sheet/Folder ID is still a `PLACEHOLDER_*` value.
- **`403 / 404 from Google API`**: Verify the service account email has **Viewer** access to the exact Sheet/Folder ID.
- **`MALFORMED_SHEET`**: The supervisor renamed required column headers. Update the column mapping via `PATCH /api/v1/integrations/:key/mapping` without losing any existing schedule data.
