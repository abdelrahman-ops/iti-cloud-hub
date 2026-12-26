import { google } from 'googleapis';
import type { AppEnv } from '../config/index.js';
import { createGoogleAuthClient } from './googleAuth.js';

export interface SheetExportResult {
  exported: boolean;
  status: 'EXPORTED' | 'AWAITING_WRITE_CREDENTIALS' | 'FAILED';
  spreadsheetId: string;
  tabTitle?: string;
  updatedRange?: string | null;
  message: string;
}

/**
 * Exports a CloudHub-created/updated problem & assignment row to the Problems Google Sheet.
 * Never fabricates success: returns AWAITING_WRITE_CREDENTIALS when running in read-only mode.
 */
export async function exportProblemToGoogleSheet(
  env: AppEnv,
  params: {
    spreadsheetId?: string;
    tabTitle?: string | null;
    dateLabel: string;
    presenterName: string;
    problemTitleOrUrl: string;
    videoUrl?: string | null;
  },
): Promise<SheetExportResult> {
  const spreadsheetId = params.spreadsheetId || env.GOOGLE_PROBLEMS_SHEET_ID;
  if (env.GOOGLE_AUTH_MODE !== 'service_account' && env.GOOGLE_AUTH_MODE !== 'oauth2') {
    return {
      exported: false,
      status: 'AWAITING_WRITE_CREDENTIALS',
      spreadsheetId,
      message:
        'Saved in CloudHub. Google Sheets write-back requires GOOGLE_SERVICE_ACCOUNT_JSON or OAuth2 credentials (Editor access).',
    };
  }
  const auth = createGoogleAuthClient(env);

  if (!auth || typeof auth === 'string') {
    return {
      exported: false,
      status: 'AWAITING_WRITE_CREDENTIALS',
      spreadsheetId,
      message:
        'Saved in CloudHub. Google Sheets write-back requires GOOGLE_SERVICE_ACCOUNT_JSON or OAuth2 credentials (Editor access).',
    };
  }

  try {
    const sheets = google.sheets({ version: 'v4', auth });
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const sheetList = meta.data.sheets ?? [];
    const targetTab =
      (params.tabTitle
        ? sheetList.find((s) => s.properties?.title?.toLowerCase() === params.tabTitle!.toLowerCase())
        : null) ??
      sheetList[sheetList.length - 1];

    const resolvedTitle = targetTab?.properties?.title ?? 'Sheet1';
    const escapedTab = resolvedTitle.replace(/'/g, "''");

    // Read header row to place Video Link in the last column
    const headerRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `'${escapedTab}'!A1:AZ1`,
    });
    const header = (headerRes.data.values?.[0] ?? []).map((c) => String(c ?? ''));
    const videoColIdx = header.findIndex((h) => h.toLowerCase().includes('video'));
    const rowWidth = Math.max(4, videoColIdx >= 0 ? videoColIdx + 1 : header.length || 4);
    const rowValues = new Array<string>(rowWidth).fill('');
    rowValues[0] = params.dateLabel;
    rowValues[1] = params.presenterName;
    rowValues[2] = params.problemTitleOrUrl;
    if (videoColIdx >= 0 && params.videoUrl) {
      rowValues[videoColIdx] = params.videoUrl;
    }

    const appendRes = await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `'${escapedTab}'!A1`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [rowValues] },
    });

    return {
      exported: true,
      status: 'EXPORTED',
      spreadsheetId,
      tabTitle: resolvedTitle,
      updatedRange: appendRes.data.updates?.updatedRange ?? null,
      message: `Exported to Google Sheet tab "${resolvedTitle}".`,
    };
  } catch (err) {
    return {
      exported: false,
      status: 'FAILED',
      spreadsheetId,
      message: err instanceof Error ? err.message : 'Google Sheets export failed.',
    };
  }
}
