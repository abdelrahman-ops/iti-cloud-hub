import { getSafeExternalUrl, parseYouTubeUrl } from '@cloudhub/shared';
import { MalformedSheetError } from './types.js';

export interface RotationSheetEntry {
  sourceRowNumber: number;
  date: string; // YYYY-MM-DD
  dateLabel: string; // e.g. "Thu, 10 Dec"
  presenterName: string;
  problemTitle: string;
  problemUrl: string | null;
  problemExternalKey: string;
  solves: Record<string, boolean | null>; // studentName -> true / false / null (blank/unknown)
  videoUrl: string | null;
  videoId: string | null;
  videoTitleHint: string | null;
}

export interface ParsedRotationSheet {
  studentNames: string[];
  entries: RotationSheetEntry[];
  dates: string[];
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function cleanHeaderName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/**
 * Infers academic year for month/day strings like "Thu, 10 Dec" or "12/Jan".
 * For ITI Intake (Oct–Jun): Oct–Dec belong to startYear, Jan–Sep belong to startYear + 1.
 */
export function inferItiAcademicDate(rawLabel: string, baseYear = 2026): { date: string; month: number; day: number } | null {
  const cleaned = rawLabel.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  // Match "Thu, 10 Dec" or "10 Dec" or "10/Dec"
  const m = cleaned.match(/(\d{1,2})[\s/\-]+([A-Za-z]{3,9})/);
  if (!m) return null;

  const day = Number.parseInt(m[1], 10);
  const monKey = m[2].slice(0, 3).toLowerCase();
  const month = MONTH_MAP[monKey];
  if (!month || day < 1 || day > 31) return null;

  // Oct–Dec -> baseYear; Jan–Sep -> baseYear + 1
  const year = month >= 10 ? baseYear : baseYear + 1;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { date: iso, month, day };
}

function prettifyProblemUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/problems\/([^/]+)/i);
    if (match) {
      return match[1]
        .split('-')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function isItiRotationSheet(rows: string[][]): boolean {
  if (!rows || rows.length < 2) return false;
  const header = rows[0].map((c) => cleanHeaderName(c).toLowerCase());
  const hasVideoCol = header.some((h) => h.includes('video'));
  const sampleRow = rows[1] ?? [];
  const hasBoolCells = sampleRow.some((c) => {
    const v = c.trim().toUpperCase();
    return v === 'TRUE' || v === 'FALSE';
  });
  return hasVideoCol && hasBoolCells && header.length >= 6;
}

/**
 * Parses the real ITI Problem-Solving Rotation sheet (gid=2024562710):
 * Header: "", "", "", <student1>, <student2>, ..., <studentN>, "Video Link"
 * Rows:   Date (merged, blank on 2nd row), Presenter, Problem (title or URL), TRUE/FALSE..., Video URL or title
 */
export function parseRotationSheet(
  rows: string[][],
  spreadsheetId: string,
  baseYear = 2026,
): ParsedRotationSheet {
  if (!rows || rows.length < 2) {
    throw new MalformedSheetError('Rotation sheet must contain a header row and at least one entry.');
  }

  const header = rows[0].map(cleanHeaderName);
  const videoColIdx = header.findIndex((h) => h.toLowerCase().includes('video'));
  if (videoColIdx < 4) {
    throw new MalformedSheetError(
      'Could not locate "Video Link" column in the problem-solving rotation sheet.',
      { header },
    );
  }

  // Student columns start at index 3 (after Date, Presenter, Problem) and end before Video Link
  const studentNames: string[] = [];
  const studentColIndices: number[] = [];
  for (let c = 3; c < videoColIdx; c += 1) {
    const name = header[c];
    if (name) {
      studentNames.push(name);
      studentColIndices.push(c);
    }
  }

  if (studentNames.length === 0) {
    throw new MalformedSheetError('No student roster columns found in the rotation sheet.');
  }

  const entries: RotationSheetEntry[] = [];
  let lastDateIso = '';
  let lastDateLabel = '';
  const dateSet = new Set<string>();

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const rawDate = (row[0] ?? '').trim();
    if (rawDate) {
      const inferred = inferItiAcademicDate(rawDate, baseYear);
      if (inferred) {
        lastDateIso = inferred.date;
        lastDateLabel = rawDate.replace(/\s+/g, ' ').trim();
      }
    }

    const presenterName = cleanHeaderName(row[1] ?? '');
    const rawProblem = (row[2] ?? '').trim();
    if (!presenterName && !rawProblem) continue;
    if (!lastDateIso) continue;

    const safeProblemUrl = getSafeExternalUrl(rawProblem);
    const problemTitle = safeProblemUrl ? prettifyProblemUrl(safeProblemUrl) : rawProblem || 'Daily Problem';
    const problemExternalKey = `${spreadsheetId.slice(0, 12)}:rot:${lastDateIso}:${slugify(presenterName || `row-${r + 1}`)}`;

    const solves: Record<string, boolean | null> = {};
    for (let i = 0; i < studentNames.length; i += 1) {
      const cell = (row[studentColIndices[i]] ?? '').trim().toUpperCase();
      if (cell === 'TRUE' || cell === 'YES' || cell === '1') {
        solves[studentNames[i]] = true;
      } else if (cell === 'FALSE' || cell === 'NO' || cell === '0') {
        solves[studentNames[i]] = false;
      } else {
        // Distinguish blank/missing/unexpected from confirmed FALSE
        solves[studentNames[i]] = null;
      }
    }

    const rawVideo = (row[videoColIdx] ?? '').trim();
    const yt = parseYouTubeUrl(rawVideo);
    const safeVideoLink = yt?.normalizedUrl ?? getSafeExternalUrl(rawVideo);
    const videoTitleHint = !safeVideoLink && rawVideo ? rawVideo : null;

    dateSet.add(lastDateIso);
    entries.push({
      sourceRowNumber: r + 1,
      date: lastDateIso,
      dateLabel: lastDateLabel,
      presenterName,
      problemTitle,
      problemUrl: safeProblemUrl,
      problemExternalKey,
      solves,
      videoUrl: safeVideoLink,
      videoId: yt?.videoId ?? null,
      videoTitleHint,
    });
  }

  return {
    studentNames,
    entries,
    dates: Array.from(dateSet).sort(),
  };
}
