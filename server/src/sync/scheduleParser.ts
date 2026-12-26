import {
  DAYS_OF_WEEK,
  DEFAULT_SCHEDULE_COLUMN_MAPPING,
  type ScheduleColumnMapping,
  type ScheduleEventType,
} from '@cloudhub/shared';
import {
  MalformedSheetError,
  type NormalizedScheduleEvent,
  type ParsedScheduleResult,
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

function normalizeDay(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  const map: Record<string, string> = {
    sun: 'Sunday',
    sunday: 'Sunday',
    الأحد: 'Sunday',
    الاحد: 'Sunday',
    mon: 'Monday',
    monday: 'Monday',
    الاثنين: 'Monday',
    الإثنين: 'Monday',
    tue: 'Tuesday',
    tues: 'Tuesday',
    tuesday: 'Tuesday',
    الثلاثاء: 'Tuesday',
    wed: 'Wednesday',
    wednesday: 'Wednesday',
    الأربعاء: 'Wednesday',
    الاربعاء: 'Wednesday',
    thu: 'Thursday',
    thur: 'Thursday',
    thurs: 'Thursday',
    thursday: 'Thursday',
    الخميس: 'Thursday',
    fri: 'Friday',
    friday: 'Friday',
    الجمعة: 'Friday',
    sat: 'Saturday',
    saturday: 'Saturday',
    السبت: 'Saturday',
  };
  if (map[clean]) return map[clean];
  for (const day of DAYS_OF_WEEK) {
    if (clean.startsWith(day.toLowerCase().slice(0, 3))) {
      return day;
    }
  }
  return null;
}

function inferEventType(rawType: string, title: string): ScheduleEventType {
  const combined = `${rawType} ${title}`.toLowerCase();
  if (combined.includes('exam') || combined.includes('quiz') || combined.includes('test')) {
    return 'EXAM';
  }
  if (combined.includes('lab') || combined.includes('hands-on') || combined.includes('practical')) {
    return 'LAB';
  }
  if (combined.includes('workshop') || combined.includes('bootcamp')) {
    return 'WORKSHOP';
  }
  if (combined.includes('deadline') || combined.includes('submission') || combined.includes('due')) {
    return 'DEADLINE';
  }
  if (combined.includes('event') || combined.includes('orientation') || combined.includes('standup')) {
    return 'EVENT';
  }
  if (rawType.trim().toLowerCase().includes('lecture') || rawType.trim() === '') {
    return 'LECTURE';
  }
  return 'OTHER';
}

function parseTimeRange(raw: string): { startTime: string; endTime: string } {
  const cleaned = raw.trim();
  if (!cleaned) return { startTime: '09:00', endTime: '11:00' };
  const parts = cleaned.split(/\s*(?:-|–|—|to)\s*/i);
  if (parts.length >= 2) {
    return { startTime: parts[0].trim(), endTime: parts[1].trim() };
  }
  return { startTime: cleaned, endTime: cleaned };
}

function findColumnIndex(headers: string[], aliases: string[]): number {
  const normalizedAliases = aliases.map(normalizeHeader);
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    if (normalizedAliases.includes(h)) return i;
  }
  for (let i = 0; i < headers.length; i += 1) {
    const h = headers[i];
    if (normalizedAliases.some((alias) => alias.length >= 3 && h.includes(alias))) return i;
  }
  return -1;
}

const MONTH_INDEX: Record<string, number> = {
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

function parseItiGridDate(raw: string, baseYear = 2026): string | null {
  const m = raw.trim().match(/^(\d{1,2})[\s/\-]+([A-Za-z]{3,9})/);
  if (!m) return null;
  const day = Number.parseInt(m[1], 10);
  const mon = MONTH_INDEX[m[2].slice(0, 3).toLowerCase()];
  if (!mon || day < 1 || day > 31) return null;
  const year = mon >= 10 ? baseYear : baseYear + 1;
  return `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseSlotTimeHeader(raw: string, fallback: { startTime: string; endTime: string }) {
  // Matches "From 9:00 am to 12:00 pm"
  const m = raw.match(/(\d{1,2}:\d{2}\s*(?:am|pm)?)\s*(?:to|-|–)\s*(\d{1,2}:\d{2}\s*(?:am|pm)?)/i);
  if (!m) return fallback;
  const to24 = (token: string) => {
    const parts = token.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!parts) return token.trim();
    let h = Number.parseInt(parts[1], 10);
    const min = parts[2];
    const ap = parts[3]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${min}`;
  };
  return { startTime: to24(m[1]), endTime: to24(m[2]) };
}

export function isItiScheduleGrid(rows: string[][]): boolean {
  if (!rows || rows.length < 4) return false;
  const r0 = rows[0].map((c) => normalizeHeader(c));
  const hasDayDate = r0[0] === 'day' && r0[1] === 'date';
  const hasSession = r0.some((c) => c.startsWith('session'));
  return hasDayDate && hasSession;
}

/**
 * Parses the real ITI full-term calendar grid (gid=683809958):
 * Row 0: Day, Date, Session 1, , Session 2, , Session 3
 * Row 1: , , From 9:00 am to 12:00 pm, , From 12:30 pm to 3:30 pm, , From 4:00 pm to 7:00 pm
 * Then 2 rows per day: subject row (with optional [Instructor]) + mode row (Lec / Lab / Online / Offline).
 */
export function parseItiScheduleGrid(rows: string[][], baseYear = 2026): ParsedScheduleResult {
  const headerRow = rows[0] ?? [];
  const timeRow = rows[1] ?? [];

  const defaultSlots = [
    { startTime: '09:00', endTime: '12:00' },
    { startTime: '12:30', endTime: '15:30' },
    { startTime: '16:00', endTime: '19:00' },
  ];

  const slots: Array<{ col: number; label: string; startTime: string; endTime: string }> = [];
  for (let c = 2; c < headerRow.length; c += 1) {
    const label = (headerRow[c] ?? '').trim();
    if (label.toLowerCase().startsWith('session')) {
      const idx = slots.length;
      const times = parseSlotTimeHeader(
        (timeRow[c] ?? '').trim(),
        defaultSlots[idx] ?? { startTime: '09:00', endTime: '12:00' },
      );
      slots.push({ col: c, label, ...times });
    }
  }

  const events: NormalizedScheduleEvent[] = [];
  const rowErrors: Array<{ rowNumber: number; code: string; message: string }> = [];

  for (let r = 2; r < rows.length; r += 2) {
    const subjectRow = rows[r] ?? [];
    const modeRow = rows[r + 1] ?? [];
    const rawDay = (subjectRow[0] ?? '').trim();
    const rawDate = (subjectRow[1] ?? '').trim();
    const dayOfWeek = normalizeDay(rawDay);
    if (!dayOfWeek || !rawDate) continue;

    const isoDate = parseItiGridDate(rawDate, baseYear) ?? rawDate;

    for (const slot of slots) {
      const rawSubject = (subjectRow[slot.col] ?? '').trim();
      if (!rawSubject) continue;

      const rawMode = (modeRow[slot.col] ?? '').trim();
      let title = rawSubject;
      let instructor: string | null = null;

      // Extract bracketed instructor e.g. "English [Maha]"
      const instMatch = rawSubject.match(/^(.+?)\s*\[([^\]]+)\]\s*$/);
      if (instMatch) {
        title = instMatch[1].trim();
        instructor = instMatch[2].trim();
      }
      // Fix common typo seen in ITI sheet
      if (title.toLowerCase() === 'engilsh') title = 'English';

      const combined = `${rawMode} ${title}`.toLowerCase();
      let eventType: ScheduleEventType = 'LECTURE';
      if (combined.includes('exam') || combined.includes('test') || combined.includes('quiz')) {
        eventType = 'EXAM';
      } else if (combined.includes('lab')) {
        eventType = 'LAB';
      } else if (combined.includes('connect day') || combined.includes('orientation')) {
        eventType = 'EVENT';
      } else if (combined.includes('workshop')) {
        eventType = 'WORKSHOP';
      }

      const location = combined.includes('online')
        ? 'Online'
        : combined.includes('offline')
          ? 'ITI Smart Village (Offline)'
          : null;

      const isCancelled = combined.includes('cancel') || combined.includes('postpone');
      const slotSlug = slugify(slot.label);
      const externalKey = `${isoDate}:${slotSlug}`;

      events.push({
        externalKey,
        sourceRowNumber: r + 1,
        title,
        eventType,
        dayOfWeek,
        eventDate: isoDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        instructor,
        location,
        trackOrGroup: null,
        notes: rawMode || null,
        isCancelled,
        rawData: {
          day: rawDay,
          date: rawDate,
          slot: slot.label,
          subject: rawSubject,
          mode: rawMode,
        },
      });
    }
  }

  if (events.length === 0) {
    throw new MalformedSheetError('ITI schedule grid detected, but zero sessions could be parsed.');
  }

  return {
    weekLabel: 'ITI Term Schedule (Oct–Jun)',
    events,
    rowErrors,
  };
}

export function parseScheduleRows(
  rows: string[][],
  customMapping?: ScheduleColumnMapping | null,
): ParsedScheduleResult {
  if (!rows || rows.length < 2) {
    throw new MalformedSheetError(
      'Schedule sheet must contain a header row and at least one data row.',
      { rowCount: rows?.length ?? 0 },
    );
  }

  // Auto-detect real ITI full-term calendar grid format
  if (isItiScheduleGrid(rows)) {
    return parseItiScheduleGrid(rows);
  }

  const mergedMapping: Required<ScheduleColumnMapping> = {
    day: customMapping?.day?.length ? customMapping.day : DEFAULT_SCHEDULE_COLUMN_MAPPING.day,
    date: customMapping?.date?.length ? customMapping.date : DEFAULT_SCHEDULE_COLUMN_MAPPING.date,
    startTime: customMapping?.startTime?.length
      ? customMapping.startTime
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.startTime,
    endTime: customMapping?.endTime?.length
      ? customMapping.endTime
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.endTime,
    timeRange: customMapping?.timeRange?.length
      ? customMapping.timeRange
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.timeRange,
    title: customMapping?.title?.length ? customMapping.title : DEFAULT_SCHEDULE_COLUMN_MAPPING.title,
    type: customMapping?.type?.length ? customMapping.type : DEFAULT_SCHEDULE_COLUMN_MAPPING.type,
    instructor: customMapping?.instructor?.length
      ? customMapping.instructor
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.instructor,
    location: customMapping?.location?.length
      ? customMapping.location
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.location,
    group: customMapping?.group?.length ? customMapping.group : DEFAULT_SCHEDULE_COLUMN_MAPPING.group,
    notes: customMapping?.notes?.length ? customMapping.notes : DEFAULT_SCHEDULE_COLUMN_MAPPING.notes,
    status: customMapping?.status?.length
      ? customMapping.status
      : DEFAULT_SCHEDULE_COLUMN_MAPPING.status,
  };

  // Scan first 6 rows to locate the header row (handles title banner rows in ITI sheets)
  let headerRowIdx = -1;
  let weekLabel: string | null = null;
  let colMap = {
    day: -1,
    date: -1,
    startTime: -1,
    endTime: -1,
    timeRange: -1,
    title: -1,
    type: -1,
    instructor: -1,
    location: -1,
    group: -1,
    notes: -1,
    status: -1,
  };

  for (let r = 0; r < Math.min(6, rows.length); r += 1) {
    const normalized = rows[r].map(normalizeHeader);
    const titleIdx = findColumnIndex(normalized, mergedMapping.title);
    const dayIdx = findColumnIndex(normalized, mergedMapping.day);
    if (titleIdx !== -1 && dayIdx !== -1) {
      headerRowIdx = r;
      colMap = {
        day: dayIdx,
        date: findColumnIndex(normalized, mergedMapping.date),
        startTime: findColumnIndex(normalized, mergedMapping.startTime),
        endTime: findColumnIndex(normalized, mergedMapping.endTime),
        timeRange: findColumnIndex(normalized, mergedMapping.timeRange),
        title: titleIdx,
        type: findColumnIndex(normalized, mergedMapping.type),
        instructor: findColumnIndex(normalized, mergedMapping.instructor),
        location: findColumnIndex(normalized, mergedMapping.location),
        group: findColumnIndex(normalized, mergedMapping.group),
        notes: findColumnIndex(normalized, mergedMapping.notes),
        status: findColumnIndex(normalized, mergedMapping.status),
      };
      break;
    } else if (!weekLabel) {
      const joined = rows[r].filter(Boolean).join(' ').trim();
      if (joined) weekLabel = joined.slice(0, 100);
    }
  }

  if (headerRowIdx === -1) {
    throw new MalformedSheetError(
      'Could not find required schedule columns (Day and Subject/Title) in the first 6 rows.',
      { previewRows: rows.slice(0, 3) },
    );
  }

  const rawHeaders = rows[headerRowIdx].map((h, idx) => h.trim() || `col_${idx + 1}`);
  const events: NormalizedScheduleEvent[] = [];
  const rowErrors: Array<{ rowNumber: number; code: string; message: string }> = [];

  // Carry forward merged cells (Google Sheets API returns empty string for merged continuation cells)
  let lastDay = '';
  let lastDate: string | null = null;
  const seenKeys = new Map<string, number>();

  for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((c) => !c || !c.trim())) continue;

    const getCell = (idx: number) => (idx >= 0 ? (row[idx] ?? '').trim() : '');
    const rawTitle = getCell(colMap.title);
    const rawDayCell = getCell(colMap.day);
    const rawDateCell = getCell(colMap.date);

    if (rawDayCell) {
      const norm = normalizeDay(rawDayCell);
      if (norm) {
        lastDay = norm;
      } else if (!rawTitle) {
        // Section banner row like "Week 12"
        weekLabel = weekLabel ?? rawDayCell;
        continue;
      } else {
        rowErrors.push({
          rowNumber: r + 1,
          code: 'INVALID_DAY',
          message: `Unrecognized day value "${rawDayCell}"`,
        });
        continue;
      }
    }

    if (rawDateCell) {
      lastDate = rawDateCell;
    }

    if (!rawTitle) continue;
    if (!lastDay) {
      rowErrors.push({
        rowNumber: r + 1,
        code: 'MISSING_DAY',
        message: `Row "${rawTitle}" has no day of week (and none to carry forward).`,
      });
      continue;
    }

    let startTime = getCell(colMap.startTime);
    let endTime = getCell(colMap.endTime);
    if (!startTime && colMap.timeRange >= 0) {
      const parsedRange = parseTimeRange(getCell(colMap.timeRange));
      startTime = parsedRange.startTime;
      endTime = parsedRange.endTime;
    }
    if (!startTime) startTime = '09:00';
    if (!endTime) endTime = startTime;

    const rawType = getCell(colMap.type);
    const instructor = getCell(colMap.instructor) || null;
    const location = getCell(colMap.location) || null;
    const trackOrGroup = getCell(colMap.group) || null;
    const notes = getCell(colMap.notes) || null;
    const statusText = getCell(colMap.status).toLowerCase();
    const isCancelled =
      statusText.includes('cancel') ||
      statusText.includes('postpone') ||
      (notes ?? '').toLowerCase().includes('[cancelled]') ||
      rawTitle.toLowerCase().includes('[cancelled]');

    const cleanTitle = rawTitle.replace(/\s*\[cancelled\]\s*/gi, '').trim();
    const rawData: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c += 1) {
      rawData[rawHeaders[c]] = (row[c] ?? '').trim();
    }

    // Stable external key derived from title + type + group (so moving a class to a new day/time is detected as MOVED_DAY / TIME_CHANGED!)
    const eventType = inferEventType(rawType, cleanTitle);
    const baseKey = slugify(`${cleanTitle}-${eventType}-${trackOrGroup ?? 'all'}`);
    const count = (seenKeys.get(baseKey) ?? 0) + 1;
    seenKeys.set(baseKey, count);
    const externalKey = count === 1 ? baseKey : `${baseKey}-${count}`;

    events.push({
      externalKey,
      sourceRowNumber: r + 1,
      title: cleanTitle,
      eventType,
      dayOfWeek: lastDay,
      eventDate: lastDate,
      startTime,
      endTime,
      instructor,
      location,
      trackOrGroup,
      notes,
      isCancelled,
      rawData,
    });
  }

  if (events.length === 0) {
    throw new MalformedSheetError(
      'Schedule sheet header was found, but zero valid schedule rows could be parsed.',
      { rowErrors },
    );
  }

  return { weekLabel, events, rowErrors };
}
