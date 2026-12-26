import { describe, expect, it } from 'vitest';
import {
  classifyDriveFile,
  computeScheduleChecksum,
  diffScheduleEvents,
  FIXTURE_PROBLEMS_V1,
  FIXTURE_SCHEDULE_MALFORMED,
  FIXTURE_SCHEDULE_V1,
  FIXTURE_SCHEDULE_V2,
  MalformedSheetError,
  parseProblemRows,
  parseScheduleRows,
} from '../../src/sync/index.js';

describe('Schedule Parser & Change Detection', () => {
  it('parses schedule rows and carries forward merged day/date cells', () => {
    const parsed = parseScheduleRows(FIXTURE_SCHEDULE_V1.values);
    expect(parsed.events.length).toBe(7);
    const sundayLab = parsed.events.find((e) => e.title === 'Linux Networking Lab');
    expect(sundayLab).toBeDefined();
    expect(sundayLab?.dayOfWeek).toBe('Sunday');
    expect(sundayLab?.eventDate).toBe('2026-12-27');
    expect(sundayLab?.eventType).toBe('LAB');
  });

  it('supports configurable column mappings when headers use custom names', () => {
    const customRows = [
      ['Weekday', 'Slot', 'Course Name', 'Trainer', 'Hall'],
      ['Wednesday', '10:00 - 12:00', 'Terraform Basics', 'Eng. Mona', 'Hall 1'],
    ];
    const parsed = parseScheduleRows(customRows, {
      day: ['weekday'],
      timeRange: ['slot'],
      title: ['course name'],
      instructor: ['trainer'],
      location: ['hall'],
    });
    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].title).toBe('Terraform Basics');
    expect(parsed.events[0].instructor).toBe('Eng. Mona');
    expect(parsed.events[0].location).toBe('Hall 1');
  });

  it('throws MalformedSheetError when required headers are missing', () => {
    expect(() => parseScheduleRows(FIXTURE_SCHEDULE_MALFORMED.values)).toThrow(MalformedSheetError);
  });

  it('computes identical checksums for identical schedules (idempotent no-op)', () => {
    const v1a = parseScheduleRows(FIXTURE_SCHEDULE_V1.values);
    const v1b = parseScheduleRows(FIXTURE_SCHEDULE_V1.values);
    expect(computeScheduleChecksum(v1a.events)).toBe(computeScheduleChecksum(v1b.events));
  });

  it('detects added, moved day, time changed, instructor changed, and cancelled events', () => {
    const v1 = parseScheduleRows(FIXTURE_SCHEDULE_V1.values);
    const v2 = parseScheduleRows(FIXTURE_SCHEDULE_V2.values);
    const diffs = diffScheduleEvents(v1.events, v2.events);

    const types = new Set(diffs.map((d) => d.changeType));
    expect(types.has('CANCELLED')).toBe(true);
    expect(types.has('TIME_CHANGED')).toBe(true);
    expect(types.has('INSTRUCTOR_CHANGED')).toBe(true);
    expect(types.has('MOVED_DAY')).toBe(true);
    expect(types.has('ADDED')).toBe(true);
  });
});

describe('Problem Sheet Parser & Drive Classifier', () => {
  it('parses problem rows preserving extra columns and stable external keys', () => {
    const parsed = parseProblemRows(
      FIXTURE_PROBLEMS_V1.values,
      FIXTURE_PROBLEMS_V1.sheetName,
      FIXTURE_PROBLEMS_V1.spreadsheetId,
    );
    expect(parsed.problems).toHaveLength(5);
    expect(parsed.problems[0].problemNumber).toBe('P-101');
    expect(parsed.problems[0].difficulty).toBe('EASY');
    expect(parsed.problems[0].extraColumns['Bonus Hint']).toBe('Use awk + sort + uniq -c');
  });

  it('classifies embeddable PDFs vs restricted Drive files accurately', () => {
    const embeddable = classifyDriveFile({
      id: 'abc123',
      name: 'Notes.pdf',
      mimeType: 'application/pdf',
      webViewLink: 'https://drive.google.com/file/d/abc123/view',
      canEmbed: true,
    });
    expect(embeddable.embedStatus).toBe('EMBEDDABLE');
    expect(embeddable.embedUrl).toContain('drive.google.com/file/d/abc123/preview');

    const restricted = classifyDriveFile({
      id: 'xyz999',
      name: 'Private.pdf',
      mimeType: 'application/pdf',
      webViewLink: 'https://drive.google.com/file/d/xyz999/view',
      canEmbed: false,
    });
    expect(restricted.embedStatus).toBe('RESTRICTED');
    expect(restricted.embedUrl).toBeNull();
  });
});
