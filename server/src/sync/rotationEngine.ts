export interface RotationCandidate {
  id: string;
  displayName: string;
  isActive: boolean;
  sortOrder: number;
}

export interface RotationHistoryRecord {
  date: string; // YYYY-MM-DD
  memberId: string;
}

export interface RotationAbsenceRecord {
  memberId: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD inclusive
}

export interface PlannedAssignment {
  date: string;
  memberIds: string[];
}

export interface RotationPlanOptions {
  candidates: RotationCandidate[];
  existingHistory: RotationHistoryRecord[];
  /** Dates that already have a published assignment (will NOT be regenerated/overwritten). */
  alreadyAssignedDates: Set<string>;
  absences: RotationAbsenceRecord[];
  /** 0 = Sunday .. 6 = Saturday */
  activeWeekdays: number[];
  /** Override map: date (YYYY-MM-DD) -> true (force training day) | false (holiday/cancelled) */
  dayOverrides: Map<string, boolean>;
  fromDate: string; // YYYY-MM-DD
  days: number;
  studentsPerDay?: number;
}

function parseIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y, m - 1, d));
}

function formatIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isTrainingDay(
  dateStr: string,
  activeWeekdays: number[],
  dayOverrides: Map<string, boolean>,
): boolean {
  if (dayOverrides.has(dateStr)) {
    return Boolean(dayOverrides.get(dateStr));
  }
  const dayOfWeek = parseIsoDate(dateStr).getUTCDay();
  return activeWeekdays.includes(dayOfWeek);
}

/**
 * Deterministic, fair rotation planner.
 * Priority queue ordering for each active training day:
 *   1. Fewest total turns so far
 *   2. Longest time since last assigned (never-assigned first)
 *   3. Stable roster sortOrder, then id
 *
 * Guarantees:
 *   - Exactly `studentsPerDay` (default 2) DISTINCT active, non-absent members per day.
 *   - Inactive or absent members are skipped cleanly.
 *   - Previously published dates are never overwritten (idempotent).
 */
export function planFairRotation(options: RotationPlanOptions): PlannedAssignment[] {
  const studentsPerDay = options.studentsPerDay ?? 2;
  const activeMembers = options.candidates
    .filter((c) => c.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  if (activeMembers.length < studentsPerDay) {
    return [];
  }

  const turnCount = new Map<string, number>();
  const lastTurnDate = new Map<string, string>();
  for (const m of activeMembers) {
    turnCount.set(m.id, 0);
  }
  for (const h of options.existingHistory) {
    if (!turnCount.has(h.memberId)) continue;
    turnCount.set(h.memberId, (turnCount.get(h.memberId) ?? 0) + 1);
    const prev = lastTurnDate.get(h.memberId);
    if (!prev || h.date > prev) {
      lastTurnDate.set(h.memberId, h.date);
    }
  }

  const isAbsent = (memberId: string, dateStr: string) =>
    options.absences.some(
      (a) => a.memberId === memberId && dateStr >= a.startDate && dateStr <= a.endDate,
    );

  const planned: PlannedAssignment[] = [];
  const start = parseIsoDate(options.fromDate);

  for (let offset = 0; offset < options.days; offset += 1) {
    const current = new Date(start.getTime());
    current.setUTCDate(start.getUTCDate() + offset);
    const dateStr = formatIsoDate(current);

    if (options.alreadyAssignedDates.has(dateStr)) {
      continue;
    }
    if (!isTrainingDay(dateStr, options.activeWeekdays, options.dayOverrides)) {
      continue;
    }

    const eligible = activeMembers.filter((m) => !isAbsent(m.id, dateStr));
    if (eligible.length < studentsPerDay) {
      continue;
    }

    // Sort by fairness: fewest turns -> oldest/no last turn -> sortOrder
    eligible.sort((a, b) => {
      const countDiff = (turnCount.get(a.id) ?? 0) - (turnCount.get(b.id) ?? 0);
      if (countDiff !== 0) return countDiff;
      const lastA = lastTurnDate.get(a.id) ?? '';
      const lastB = lastTurnDate.get(b.id) ?? '';
      if (lastA !== lastB) return lastA.localeCompare(lastB);
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.id.localeCompare(b.id);
    });

    const chosen = eligible.slice(0, studentsPerDay).map((m) => m.id);
    for (const memberId of chosen) {
      turnCount.set(memberId, (turnCount.get(memberId) ?? 0) + 1);
      lastTurnDate.set(memberId, dateStr);
    }

    planned.push({ date: dateStr, memberIds: chosen });
  }

  return planned;
}
