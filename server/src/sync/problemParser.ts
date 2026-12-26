import {
  DEFAULT_PROBLEM_COLUMN_MAPPING,
  getSafeExternalUrl,
  type ProblemColumnMapping,
  type ProblemDifficulty,
} from '@cloudhub/shared';
import {
  MalformedSheetError,
  type NormalizedProblem,
  type ParsedProblemsResult,
} from './types.js';

function normalizeHeader(cell: string): string {
  return cell
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  const normalizedAliases = aliases.map(normalizeHeader);
  for (let i = 0; i < headers.length; i += 1) {
    if (normalizedAliases.includes(headers[i])) return i;
  }
  for (let i = 0; i < headers.length; i += 1) {
    if (normalizedAliases.some((a) => a.length >= 3 && headers[i].includes(a))) return i;
  }
  return -1;
}

function parseDifficulty(raw: string): ProblemDifficulty {
  const v = raw.trim().toLowerCase();
  if (v.includes('easy') || v === '1' || v.includes('beginner')) return 'EASY';
  if (v.includes('med') || v === '2' || v.includes('intermediate')) return 'MEDIUM';
  if (v.includes('hard') || v === '3' || v.includes('advanced')) return 'HARD';
  return 'UNKNOWN';
}

function parseDateSafe(raw: string): Date | null {
  const clean = raw.trim();
  if (!clean) return null;
  const parsed = Date.parse(clean);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed);
}

function parseReferences(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseProblemRows(
  rows: string[][],
  sheetName: string,
  spreadsheetId: string,
  customMapping?: ProblemColumnMapping | null,
): ParsedProblemsResult {
  if (!rows || rows.length < 2) {
    throw new MalformedSheetError(
      'Problem sheet must contain a header row and at least one problem row.',
      { rowCount: rows?.length ?? 0 },
    );
  }

  const mapping: Required<ProblemColumnMapping> = {
    problemNumber: customMapping?.problemNumber?.length
      ? customMapping.problemNumber
      : DEFAULT_PROBLEM_COLUMN_MAPPING.problemNumber,
    title: customMapping?.title?.length ? customMapping.title : DEFAULT_PROBLEM_COLUMN_MAPPING.title,
    statement: customMapping?.statement?.length
      ? customMapping.statement
      : DEFAULT_PROBLEM_COLUMN_MAPPING.statement,
    description: customMapping?.description?.length
      ? customMapping.description
      : DEFAULT_PROBLEM_COLUMN_MAPPING.description,
    topic: customMapping?.topic?.length ? customMapping.topic : DEFAULT_PROBLEM_COLUMN_MAPPING.topic,
    difficulty: customMapping?.difficulty?.length
      ? customMapping.difficulty
      : DEFAULT_PROBLEM_COLUMN_MAPPING.difficulty,
    assignedAt: customMapping?.assignedAt?.length
      ? customMapping.assignedAt
      : DEFAULT_PROBLEM_COLUMN_MAPPING.assignedAt,
    deadline: customMapping?.deadline?.length
      ? customMapping.deadline
      : DEFAULT_PROBLEM_COLUMN_MAPPING.deadline,
    references: customMapping?.references?.length
      ? customMapping.references
      : DEFAULT_PROBLEM_COLUMN_MAPPING.references,
    url: customMapping?.url?.length ? customMapping.url : DEFAULT_PROBLEM_COLUMN_MAPPING.url,
    set: customMapping?.set?.length ? customMapping.set : DEFAULT_PROBLEM_COLUMN_MAPPING.set,
  };

  let headerRowIdx = -1;
  let colMap = {
    problemNumber: -1,
    title: -1,
    statement: -1,
    description: -1,
    topic: -1,
    difficulty: -1,
    assignedAt: -1,
    deadline: -1,
    references: -1,
    url: -1,
    set: -1,
  };

  for (let r = 0; r < Math.min(5, rows.length); r += 1) {
    const normalized = rows[r].map(normalizeHeader);
    const titleIdx = findColumnIndex(normalized, mapping.title);
    if (titleIdx !== -1) {
      headerRowIdx = r;
      colMap = {
        problemNumber: findColumnIndex(normalized, mapping.problemNumber),
        title: titleIdx,
        statement: findColumnIndex(normalized, mapping.statement),
        description: findColumnIndex(normalized, mapping.description),
        topic: findColumnIndex(normalized, mapping.topic),
        difficulty: findColumnIndex(normalized, mapping.difficulty),
        assignedAt: findColumnIndex(normalized, mapping.assignedAt),
        deadline: findColumnIndex(normalized, mapping.deadline),
        references: findColumnIndex(normalized, mapping.references),
        url: findColumnIndex(normalized, mapping.url),
        set: findColumnIndex(normalized, mapping.set),
      };
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new MalformedSheetError(
      'Could not locate required "Title" / "Problem" column in the problem sheet.',
      { previewRows: rows.slice(0, 3) },
    );
  }

  const rawHeaders = rows[headerRowIdx].map((h, idx) => h.trim() || `col_${idx + 1}`);
  const knownIndices = new Set(Object.values(colMap).filter((idx) => idx >= 0));

  const problems: NormalizedProblem[] = [];
  const rowErrors: Array<{ rowNumber: number; code: string; message: string }> = [];
  const seenKeys = new Set<string>();

  for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const getCell = (idx: number) => (idx >= 0 ? (row[idx] ?? '').trim() : '');
    const title = getCell(colMap.title);
    if (!title) continue;

    const problemNumber = getCell(colMap.problemNumber) || null;
    const stablePart = problemNumber ? `num-${slugify(problemNumber)}` : `title-${slugify(title)}`;
    const externalKey = `${spreadsheetId.slice(0, 12)}:${slugify(sheetName)}:${stablePart}`;

    if (seenKeys.has(externalKey)) {
      rowErrors.push({
        rowNumber: r + 1,
        code: 'DUPLICATE_KEY',
        message: `Duplicate problem identifier "${problemNumber ?? title}" skipped.`,
      });
      continue;
    }
    seenKeys.add(externalKey);

    const extraColumns: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c += 1) {
      if (!knownIndices.has(c)) {
        const val = (row[c] ?? '').trim();
        if (val) extraColumns[rawHeaders[c]] = val;
      }
    }

    const setTitle = getCell(colMap.set) || sheetName || 'Supervisor Problem Set';

    problems.push({
      externalKey,
      sourceRowNumber: r + 1,
      sourceSheetName: sheetName,
      problemNumber,
      title,
      statement: getCell(colMap.statement) || null,
      description: getCell(colMap.description) || null,
      topic: getCell(colMap.topic) || null,
      difficulty: parseDifficulty(getCell(colMap.difficulty)),
      assignedAt: parseDateSafe(getCell(colMap.assignedAt)),
      deadlineAt: parseDateSafe(getCell(colMap.deadline)),
      references: parseReferences(getCell(colMap.references)),
      externalUrl: getSafeExternalUrl(getCell(colMap.url)),
      setTitle,
      extraColumns,
    });
  }

  if (problems.length === 0) {
    throw new MalformedSheetError('Problem sheet contained zero valid problem rows.', { rowErrors });
  }

  return { problems, rowErrors };
}
