import { createHash } from 'node:crypto';
import type { ScheduleChangeType } from '@cloudhub/shared';
import type { NormalizedScheduleEvent } from './types.js';

export interface FieldChange {
  field: string;
  before: string | boolean | null;
  after: string | boolean | null;
}

export interface ComputedScheduleDiff {
  externalKey: string;
  changeType: ScheduleChangeType;
  eventTitle: string;
  fieldChanges: FieldChange[];
}

export function computeScheduleChecksum(events: NormalizedScheduleEvent[]): string {
  const canonical = [...events]
    .sort((a, b) => a.externalKey.localeCompare(b.externalKey))
    .map((e) => ({
      externalKey: e.externalKey,
      title: e.title,
      eventType: e.eventType,
      dayOfWeek: e.dayOfWeek,
      eventDate: e.eventDate,
      startTime: e.startTime,
      endTime: e.endTime,
      instructor: e.instructor,
      location: e.location,
      trackOrGroup: e.trackOrGroup,
      notes: e.notes,
      isCancelled: e.isCancelled,
    }));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function diffScheduleEvents(
  previous: Array<{
    externalKey: string;
    title: string;
    dayOfWeek: string;
    eventDate: string | null;
    startTime: string;
    endTime: string;
    instructor: string | null;
    location: string | null;
    isCancelled: boolean;
  }>,
  next: NormalizedScheduleEvent[],
): ComputedScheduleDiff[] {
  const prevMap = new Map(previous.map((e) => [e.externalKey, e]));
  const nextMap = new Map(next.map((e) => [e.externalKey, e]));
  const diffs: ComputedScheduleDiff[] = [];

  for (const event of next) {
    const old = prevMap.get(event.externalKey);
    if (!old) {
      diffs.push({
        externalKey: event.externalKey,
        changeType: 'ADDED',
        eventTitle: event.title,
        fieldChanges: [
          { field: 'dayOfWeek', before: null, after: event.dayOfWeek },
          { field: 'time', before: null, after: `${event.startTime} - ${event.endTime}` },
        ],
      });
      continue;
    }

    const fieldChanges: FieldChange[] = [];
    if (old.isCancelled !== event.isCancelled) {
      fieldChanges.push({ field: 'isCancelled', before: old.isCancelled, after: event.isCancelled });
    }
    if (old.dayOfWeek !== event.dayOfWeek) {
      fieldChanges.push({ field: 'dayOfWeek', before: old.dayOfWeek, after: event.dayOfWeek });
    }
    if (old.startTime !== event.startTime || old.endTime !== event.endTime) {
      fieldChanges.push({
        field: 'time',
        before: `${old.startTime} - ${old.endTime}`,
        after: `${event.startTime} - ${event.endTime}`,
      });
    }
    if ((old.instructor ?? '') !== (event.instructor ?? '')) {
      fieldChanges.push({ field: 'instructor', before: old.instructor, after: event.instructor });
    }
    if ((old.location ?? '') !== (event.location ?? '')) {
      fieldChanges.push({ field: 'location', before: old.location, after: event.location });
    }
    if (old.title !== event.title) {
      fieldChanges.push({ field: 'title', before: old.title, after: event.title });
    }

    if (fieldChanges.length > 0) {
      let changeType: ScheduleChangeType = 'UPDATED';
      if (!old.isCancelled && event.isCancelled) {
        changeType = 'CANCELLED';
      } else if (old.isCancelled && !event.isCancelled) {
        changeType = 'RESTORED';
      } else if (old.dayOfWeek !== event.dayOfWeek) {
        changeType = 'MOVED_DAY';
      } else if (old.startTime !== event.startTime || old.endTime !== event.endTime) {
        changeType = 'TIME_CHANGED';
      } else if ((old.instructor ?? '') !== (event.instructor ?? '')) {
        changeType = 'INSTRUCTOR_CHANGED';
      } else if ((old.location ?? '') !== (event.location ?? '')) {
        changeType = 'LOCATION_CHANGED';
      } else if (old.title !== event.title) {
        changeType = 'TITLE_CHANGED';
      }

      diffs.push({
        externalKey: event.externalKey,
        changeType,
        eventTitle: event.title,
        fieldChanges,
      });
    }
  }

  for (const old of previous) {
    if (!nextMap.has(old.externalKey) && !old.isCancelled) {
      diffs.push({
        externalKey: old.externalKey,
        changeType: 'CANCELLED',
        eventTitle: old.title,
        fieldChanges: [
          { field: 'removed', before: false, after: true },
          { field: 'dayOfWeek', before: old.dayOfWeek, after: null },
        ],
      });
    }
  }

  return diffs;
}
