import { google } from 'googleapis';
import { parseCsv } from './csvParser.js';
import type { GoogleAuthClient } from './googleAuth.js';
import type { GoogleSheetsReader, SheetReadResult, SheetTabInfo } from './types.js';

export function isWeeklyTabTitle(title: string): boolean {
  return /^(week|wk|w)\s*[-_#]?\s*\d+/i.test(title.trim());
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      attempt += 1;
      const status =
        typeof err === 'object' && err !== null && 'code' in err
          ? Number((err as { code?: number }).code)
          : 0;
      const retryable = status === 429 || (status >= 500 && status <= 599);
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = Math.min(4000, 400 * 2 ** (attempt - 1));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/**
 * Official Google Sheets API v4 reader (supports Service Account, OAuth2, or API Key).
 * Also accepts numeric GIDs in `sheetName` and resolves them to the tab title automatically.
 */
export class LiveGoogleSheetsReader implements GoogleSheetsReader {
  private readonly authOrKey: GoogleAuthClient | string;

  constructor(authOrKey: GoogleAuthClient | string) {
    this.authOrKey = authOrKey;
  }

  async listTabs(spreadsheetId: string): Promise<SheetTabInfo[]> {
    const sheets = google.sheets({ version: 'v4', auth: this.authOrKey });
    const meta = await withRetry(() =>
      sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets.properties(sheetId,title,index)',
      }),
    );
    return (meta.data.sheets ?? []).map((s, idx) => ({
      sheetId: String(s.properties?.sheetId ?? ''),
      title: s.properties?.title ?? `Sheet${idx + 1}`,
      index: s.properties?.index ?? idx,
    }));
  }

  async readSheet(spreadsheetId: string, sheetName?: string | null): Promise<SheetReadResult> {
    const sheets = google.sheets({ version: 'v4', auth: this.authOrKey });

    let resolvedTab = sheetName?.trim() || '';
    const isNumericGid = /^\d+$/.test(resolvedTab);

    if (!resolvedTab || isNumericGid) {
      const meta = await withRetry(() =>
        sheets.spreadsheets.get({
          spreadsheetId,
          fields: 'sheets.properties(sheetId,title)',
        }),
      );
      const sheetList = meta.data.sheets ?? [];
      if (isNumericGid) {
        const targetGid = Number.parseInt(resolvedTab, 10);
        const match = sheetList.find((s) => s.properties?.sheetId === targetGid);
        resolvedTab = match?.properties?.title ?? sheetList[0]?.properties?.title ?? 'Sheet1';
      } else {
        resolvedTab = sheetList[0]?.properties?.title ?? 'Sheet1';
      }
    }

    const escapedTab = resolvedTab.replace(/'/g, "''");
    const response = await withRetry(() =>
      sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${escapedTab}'!A1:AZ1000`,
        valueRenderOption: 'FORMATTED_VALUE',
      }),
    );

    const rows = (response.data.values ?? []).map((row) =>
      row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))),
    );

    return {
      spreadsheetId,
      sheetName: resolvedTab,
      values: rows,
    };
  }
}

/**
 * Read-only CSV export reader for link-shared ("Anyone with the link can view") Google Sheets.
 * Used when no service account/OAuth/API key is configured. Never writes to Google Sheets.
 */
export class PublicCsvSheetsReader implements GoogleSheetsReader {
  async listTabs(spreadsheetId: string): Promise<SheetTabInfo[]> {
    const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'CloudHub-Sync/1.0' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return [];
      const html = await res.text();
      const tabs: SheetTabInfo[] = [];
      const seen = new Set<string>();
      const regex = /items\.push\(\{name:\s*"([^"]+)"[^}]*?gid:\s*"(\d+)"/g;
      let match: RegExpExecArray | null;
      let idx = 0;
      while ((match = regex.exec(html)) !== null) {
        const title = match[1].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) =>
          String.fromCharCode(Number.parseInt(hex, 16)),
        );
        const sheetId = match[2];
        if (!seen.has(sheetId)) {
          seen.add(sheetId);
          tabs.push({ sheetId, title, index: idx++ });
        }
      }
      return tabs;
    } catch {
      return [];
    }
  }

  async readSheet(spreadsheetId: string, gidOrTab?: string | null): Promise<SheetReadResult> {
    const gid = gidOrTab && /^\d+$/.test(gidOrTab.trim()) ? gidOrTab.trim() : '';
    const url = gid
      ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`
      : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv`;

    const response = await withRetry(async () => {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'CloudHub-Sync/1.0' },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        const err = new Error(`Google Sheets CSV export returned HTTP ${res.status}`) as Error & {
          code?: number;
        };
        err.code = res.status;
        throw err;
      }
      return res.text();
    });

    const values = parseCsv(response);
    return {
      spreadsheetId,
      sheetName: gid ? `gid:${gid}` : 'Sheet1',
      values,
    };
  }
}
