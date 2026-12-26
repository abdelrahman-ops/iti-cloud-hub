import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { DAYS_OF_WEEK } from '@cloudhub/shared';
import { getGoogleAuthStatus, type AppEnv } from '../config/index.js';
import { requireAuth } from '../lib/auth.js';
import { buildSheetsReader, SyncConflictError, SyncService } from '../sync/index.js';

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function toIcsDateTime(dateStr: string | null, timeStr: string, dayOfWeek: string): string {
  let baseDate: Date;
  if (dateStr && !Number.isNaN(Date.parse(dateStr))) {
    baseDate = new Date(dateStr);
  } else {
    const now = new Date();
    const targetIdx = DAYS_OF_WEEK.indexOf(dayOfWeek as (typeof DAYS_OF_WEEK)[number]);
    const diff = targetIdx >= 0 ? (targetIdx - now.getDay() + 7) % 7 : 0;
    baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  }
  const [hhRaw, mmRaw] = timeStr.split(':');
  const hh = String(Number.parseInt(hhRaw ?? '9', 10) || 9).padStart(2, '0');
  const mm = String(Number.parseInt(mmRaw ?? '0', 10) || 0).padStart(2, '0');
  const yyyy = baseDate.getFullYear();
  const mon = String(baseDate.getMonth() + 1).padStart(2, '0');
  const dd = String(baseDate.getDate()).padStart(2, '0');
  return `${yyyy}${mon}${dd}T${hh}${mm}00`;
}

const STALE_SCHEDULE_HOURS = 24;

function computeScheduleSyncState(integration: {
  lastStatus: string;
  lastSuccessAt: Date | null;
} | null): 'IDLE' | 'SYNCING' | 'SYNCED' | 'FAILED' | 'STALE' {
  if (!integration) return 'IDLE';
  if (integration.lastStatus === 'RUNNING') return 'SYNCING';
  if (integration.lastStatus === 'FAILED') return 'FAILED';
  if (!integration.lastSuccessAt) return 'IDLE';
  const ageMs = Date.now() - integration.lastSuccessAt.getTime();
  if (ageMs > STALE_SCHEDULE_HOURS * 60 * 60 * 1000) return 'STALE';
  return 'SYNCED';
}

export async function registerScheduleRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  const syncService = new SyncService(prisma);

  app.get('/schedule/current', async () => {
    const [version, integration, latestRun] = await Promise.all([
      prisma.scheduleVersion.findFirst({
        where: { isCurrent: true },
        include: {
          events: { orderBy: [{ startTime: 'asc' }] },
          diffsTo: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { versionNumber: 'desc' },
      }),
      prisma.externalIntegration.findUnique({
        where: { key: 'schedule-main' },
        select: {
          key: true,
          name: true,
          sourceId: true,
          sheetName: true,
          lastSyncAt: true,
          lastSuccessAt: true,
          lastStatus: true,
          lastError: true,
        },
      }),
      prisma.syncRun.findFirst({
        where: { integration: { key: 'schedule-main' } },
        orderBy: { startedAt: 'desc' },
        select: {
          id: true,
          trigger: true,
          status: true,
          startedAt: true,
          finishedAt: true,
          itemsProcessed: true,
        },
      }),
    ]);

    const syncState = computeScheduleSyncState(integration);

    return {
      ok: true,
      data: {
        version: version
          ? {
              id: version.id,
              versionNumber: version.versionNumber,
              weekLabel: version.weekLabel,
              changesSummary: version.changesSummary,
              createdAt: version.createdAt.toISOString(),
              events: version.events,
              diffs: version.diffsTo,
            }
          : null,
        integration,
        syncState,
        isUpToDate: syncState === 'SYNCED',
        latestRun,
      },
    };
  });

  // Manual Google Sheets Synchronization for Schedule (uses single authoritative SyncService)
  app.post('/schedule/sync', async (request, reply) => {
    if (!requireAuth(request, reply)) return;

    const integration = await prisma.externalIntegration.findUnique({
      where: { key: 'schedule-main' },
    });
    if (!integration) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Schedule integration is not configured.' },
      });
    }

    const authStatus = getGoogleAuthStatus(env);
    if (!authStatus.configured || !integration.sourceId || integration.sourceId.startsWith('PLACEHOLDER_')) {
      return reply.status(422).send({
        ok: false,
        error: {
          code: 'AWAITING_CREDENTIALS',
          message: 'Google Sheets connection is not configured yet. Displaying the last saved schedule.',
        },
      });
    }

    try {
      const outcome = await syncService.syncSchedule({
        integrationKey: 'schedule-main',
        reader: buildSheetsReader(env),
        trigger: 'MANUAL',
        triggeredByUserId: request.user!.id,
        notifyUsers: true,
      });

      if (outcome.status === 'FAILED' || outcome.status === 'AWAITING_CREDENTIALS') {
        return reply.status(502).send({
          ok: false,
          error: {
            code: 'SYNC_FAILED',
            message:
              'Could not refresh from Google Sheets right now. Your last valid schedule is still safely preserved.',
          },
        });
      }

      return { ok: true, data: { outcome } };
    } catch (err) {
      if (err instanceof SyncConflictError) {
        return reply.status(409).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      return reply.status(502).send({
        ok: false,
        error: {
          code: 'SYNC_FAILED',
          message:
            'Unable to reach Google Sheets right now. Your last valid schedule remains intact — please try again shortly.',
        },
      });
    }
  });

  app.get('/schedule/versions', async () => {
    const versions = await prisma.scheduleVersion.findMany({
      orderBy: { versionNumber: 'desc' },
      take: 20,
      include: {
        _count: { select: { events: true, diffsTo: true } },
      },
    });
    return { ok: true, data: { versions } };
  });

  app.get('/schedule/versions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const version = await prisma.scheduleVersion.findUnique({
      where: { id },
      include: {
        events: { orderBy: [{ startTime: 'asc' }] },
        diffsTo: true,
      },
    });
    if (!version) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Schedule version not found.' },
      });
    }
    return { ok: true, data: { version } };
  });

  app.get('/schedule/changes', async () => {
    const current = await prisma.scheduleVersion.findFirst({
      where: { isCurrent: true },
      orderBy: { versionNumber: 'desc' },
    });
    if (!current) {
      return { ok: true, data: { diffs: [], versionNumber: null } };
    }
    const diffs = await prisma.scheduleDiff.findMany({
      where: { toVersionId: current.id },
      orderBy: { createdAt: 'desc' },
    });
    return {
      ok: true,
      data: {
        versionNumber: current.versionNumber,
        weekLabel: current.weekLabel,
        diffs,
      },
    };
  });

  app.get('/schedule/export.ics', async (_request, reply) => {
    const current = await prisma.scheduleVersion.findFirst({
      where: { isCurrent: true },
      include: { events: true },
      orderBy: { versionNumber: 'desc' },
    });

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//CloudHub//ITI Cloud Track//EN',
      'CALSCALE:GREGORIAN',
    ];

    for (const ev of current?.events ?? []) {
      if (ev.isCancelled) continue;
      const dtStart = toIcsDateTime(ev.eventDate, ev.startTime, ev.dayOfWeek);
      const dtEnd = toIcsDateTime(ev.eventDate, ev.endTime, ev.dayOfWeek);
      lines.push(
        'BEGIN:VEVENT',
        `UID:${ev.id}@cloudhub.local`,
        `SUMMARY:${escapeIcs(`[${ev.eventType}] ${ev.title}`)}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        ...(ev.location ? [`LOCATION:${escapeIcs(ev.location)}`] : []),
        ...(ev.instructor || ev.notes
          ? [`DESCRIPTION:${escapeIcs([ev.instructor, ev.notes].filter(Boolean).join(' — '))}`]
          : []),
        'END:VEVENT',
      );
    }

    lines.push('END:VCALENDAR');

    reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="cloudhub-schedule.ics"');
    return reply.send(lines.join('\r\n'));
  });
}
