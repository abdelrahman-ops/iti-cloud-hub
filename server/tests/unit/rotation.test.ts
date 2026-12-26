import { describe, expect, it } from 'vitest';
import { parseYouTubeUrl } from '@cloudhub/shared';
import { youtubeUrlSchema } from '@cloudhub/validation';
import {
  isItiRotationSheet,
  isItiScheduleGrid,
  parseCsv,
  parseItiScheduleGrid,
  parseRotationSheet,
  planFairRotation,
} from '../../src/sync/index.js';

describe('Real ITI Schedule Grid Parser', () => {
  const sampleGrid = parseCsv(
    [
      'Day,Date,Session 1,,Session 2,,Session 3',
      ',,From 9:00 am to 12:00 pm,,From 12:30 pm to 3:30 pm,,From 4:00 pm to 7:00 pm',
      'Wed,25/Nov,English [Maha],,English [Maha],,',
      ',,Online,,Online,,',
      'Tue,03/Nov,English,,Engilsh,,',
      ',,Offline,,Offline,,',
      'Thu,24/Dec,Python,,Python,,',
      ',,Lec / Online,,Lab / Online,,',
    ].join('\n'),
  );

  it('auto-detects and parses the 2-row-per-day ITI calendar grid', () => {
    expect(isItiScheduleGrid(sampleGrid)).toBe(true);
    const parsed = parseItiScheduleGrid(sampleGrid, 2026);
    expect(parsed.events.length).toBe(6);

    const engMaha = parsed.events.find((e) => e.eventDate === '2026-11-25');
    expect(engMaha?.title).toBe('English');
    expect(engMaha?.instructor).toBe('Maha');
    expect(engMaha?.location).toBe('Online');
    expect(engMaha?.startTime).toBe('09:00');
    expect(engMaha?.endTime).toBe('12:00');

    const typoFix = parsed.events.find(
      (e) => e.eventDate === '2026-11-03' && e.startTime === '12:30',
    );
    expect(typoFix?.title).toBe('English');
    expect(typoFix?.location).toBe('ITI Smart Village (Offline)');

    const pyLab = parsed.events.find(
      (e) => e.eventDate === '2026-12-24' && e.eventType === 'LAB',
    );
    expect(pyLab?.title).toBe('Python');
    expect(pyLab?.externalKey).toBe('2026-12-24:session-2');
  });
});

describe('Real ITI Rotation Sheet Parser (CSV with quoted newlines)', () => {
  const sampleRotationCsv = [
    ',,,A. Ataa,A. Gad,"Ahmed\nMaher",Video Link',
    '"Thu, 10 Dec",A. Ataa,https://leetcode.com/problems/roman-to-integer/description/,TRUE,FALSE,TRUE,https://youtu.be/QwftI5C5xi4',
    ',A. Gad,Middle of the Linked List - LeetCode,FALSE,TRUE,FALSE,Some Video Title Without URL',
  ].join('\n');

  it('parses quoted multi-line headers, merged dates, TRUE/FALSE matrix, and video URLs vs titles', () => {
    const rows = parseCsv(sampleRotationCsv);
    expect(isItiRotationSheet(rows)).toBe(true);

    const parsed = parseRotationSheet(rows, '17R0KEQB9E54bQvfF3RHyz7nCfIKLT39mXrJrWA5h4So', 2026);
    expect(parsed.studentNames).toEqual(['A. Ataa', 'A. Gad', 'Ahmed Maher']);
    expect(parsed.entries).toHaveLength(2);

    const first = parsed.entries[0];
    expect(first.date).toBe('2026-12-10');
    expect(first.problemTitle).toBe('Roman To Integer');
    expect(first.solves['A. Ataa']).toBe(true);
    expect(first.solves['A. Gad']).toBe(false);
    expect(first.solves['Ahmed Maher']).toBe(true);
    expect(first.videoId).toBe('QwftI5C5xi4');

    const second = parsed.entries[1];
    expect(second.date).toBe('2026-12-10'); // Carried forward!
    expect(second.videoUrl).toBeNull();
    expect(second.videoTitleHint).toBe('Some Video Title Without URL');
  });
});

describe('Deterministic Fair Rotation Engine (22 students)', () => {
  const roster = Array.from({ length: 22 }, (_, i) => ({
    id: `m-${String(i + 1).padStart(2, '0')}`,
    displayName: `Student ${i + 1}`,
    isActive: true,
    sortOrder: i,
  }));

  it('assigns exactly 2 distinct active members per training day with fair spread over a full cycle', () => {
    const plan = planFairRotation({
      candidates: roster,
      existingHistory: [],
      alreadyAssignedDates: new Set(),
      absences: [],
      activeWeekdays: [0, 1, 2, 3, 4], // Sun–Thu
      dayOverrides: new Map(),
      fromDate: '2026-12-27', // Sunday
      days: 15, // 11 training days = 22 slots = every student gets exactly 1 turn!
      studentsPerDay: 2,
    });

    expect(plan).toHaveLength(11);
    const counts = new Map<string, number>();
    for (const day of plan) {
      expect(day.memberIds).toHaveLength(2);
      expect(day.memberIds[0]).not.toBe(day.memberIds[1]);
      for (const id of day.memberIds) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    expect(counts.size).toBe(22);
    for (const c of counts.values()) {
      expect(c).toBe(1);
    }
  });

  it('skips inactive students, absent students, holidays, and already-published dates', () => {
    const candidates = roster.slice(0, 6).map((m, idx) => ({
      ...m,
      isActive: idx !== 0, // m-01 inactive
    }));

    const plan = planFairRotation({
      candidates,
      existingHistory: [{ date: '2026-12-27', memberId: 'm-02' }],
      alreadyAssignedDates: new Set(['2026-12-27']),
      absences: [{ memberId: 'm-03', startDate: '2026-12-28', endDate: '2026-12-28' }],
      activeWeekdays: [0, 1, 2, 3, 4],
      dayOverrides: new Map([['2026-12-29', false]]), // Holiday
      fromDate: '2026-12-27',
      days: 4, // 27(published), 28(active, m-03 absent), 29(holiday), 30(active)
      studentsPerDay: 2,
    });

    expect(plan.map((d) => d.date)).toEqual(['2026-12-28', '2026-12-30']);
    for (const d of plan) {
      expect(d.memberIds).not.toContain('m-01');
    }
    expect(plan[0].memberIds).not.toContain('m-03');
  });

  it('is strictly deterministic and idempotent', () => {
    const args = {
      candidates: roster,
      existingHistory: [],
      alreadyAssignedDates: new Set<string>(),
      absences: [],
      activeWeekdays: [0, 1, 2, 3, 4],
      dayOverrides: new Map<string, boolean>(),
      fromDate: '2027-01-03',
      days: 7,
      studentsPerDay: 2,
    };
    expect(planFairRotation(args)).toEqual(planFairRotation(args));
  });
});

describe('YouTube URL Parser & Validator', () => {
  it('extracts video IDs from watch, youtu.be, shorts, and embed URLs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=FLyO8Wqr0sk')?.videoId).toBe('FLyO8Wqr0sk');
    expect(parseYouTubeUrl('https://youtu.be/Sbxz2MxDWrc?si=YBqH0_nN8Cr4yKRn')?.videoId).toBe('Sbxz2MxDWrc');
    expect(parseYouTubeUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.videoId).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeUrl('https://www.youtube.com/embed/edDErf65i9E')?.thumbnailUrl).toBe(
      'https://i.ytimg.com/vi/edDErf65i9E/hqdefault.jpg',
    );
  });

  it('rejects non-YouTube, javascript:, and malformed URLs', () => {
    expect(parseYouTubeUrl('https://vimeo.com/123456789')).toBeNull();
    expect(parseYouTubeUrl('javascript:alert(1)')).toBeNull();
    expect(parseYouTubeUrl('Just a video title')).toBeNull();
    expect(youtubeUrlSchema.safeParse('https://example.com/video').success).toBe(false);
    expect(youtubeUrlSchema.safeParse('https://youtu.be/Sbxz2MxDWrc').success).toBe(true);
  });
});
