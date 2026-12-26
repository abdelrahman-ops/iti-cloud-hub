import pino from 'pino';
import { getEnv, getGoogleAuthStatus } from './config/index.js';
import {
  createGoogleAuthClient,
  LiveGoogleDriveReader,
  LiveGoogleSheetsReader,
  PublicCsvSheetsReader,
  PublicDriveFolderReader,
  SyncService,
} from './sync/index.js';
import { prisma } from './lib/prisma.js';
import { NotificationService } from './lib/notifications.js';

const logger = pino({
  name: 'cloudhub-worker',
  redact: ['err.config.headers', 'err.response.config.headers', 'headers.authorization'],
});

function getCairoWeekdayAndDate(timezone: string): { weekday: string; isoDate: string } {
  try {
    const now = new Date();
    const weekday = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: timezone,
    }).format(now);
    const isoDate = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timezone,
    }).format(now);
    return { weekday, isoDate };
  } catch {
    const now = new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return { weekday: days[now.getDay()], isoDate: now.toISOString().slice(0, 10) };
  }
}

function isPeakScheduleDay(timezone: string): boolean {
  const { weekday } = getCairoWeekdayAndDate(timezone);
  return weekday === 'Wednesday' || weekday === 'Thursday';
}

function isTrainingDayForProblems(timezone: string): boolean {
  const { weekday } = getCairoWeekdayAndDate(timezone);
  // ITI active training days in Africa/Cairo: Sunday through Thursday
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'].includes(weekday);
}

async function dispatchDueReminders(notifications: NotificationService) {
  const due = await prisma.personalReminder.findMany({
    where: {
      isSent: false,
      remindAt: { lte: new Date() },
    },
    take: 50,
  });

  for (const r of due) {
    await notifications.dispatch({
      userIds: [r.userId],
      type: r.examId ? 'EXAM_REMINDER' : r.problemId ? 'PROBLEM_DEADLINE' : 'REMINDER',
      title: r.title,
      body: 'Scheduled reminder from CloudHub.',
      link: r.examId ? '/exams' : r.problemId ? `/problems/${r.problemId}` : '/',
      dedupeKeyPrefix: `reminder:${r.id}`,
    });
    await prisma.personalReminder.update({
      where: { id: r.id },
      data: { isSent: true },
    });
  }
  if (due.length > 0) {
    logger.info({ count: due.length }, 'Dispatched due personal reminders');
  }
}

async function main() {
  const env = getEnv();
  const syncService = new SyncService(prisma);
  const notifications = new NotificationService(prisma);
  let running = true;

  const lastRun: Record<string, number> = {
    schedule: 0,
    problems: 0,
    drive: 0,
    reminders: 0,
    push: 0,
  };
  let lastSaturdayReconcileDate = '';

  async function tick() {
    if (!running) return;
    const now = Date.now();
    const authStatus = getGoogleAuthStatus(env);
    const isPeak = isPeakScheduleDay(env.SYNC_TIMEZONE);
    const scheduleIntervalMs =
      (isPeak ? env.SCHEDULE_SYNC_PEAK_MINUTES : env.SCHEDULE_SYNC_NORMAL_MINUTES) * 60_000;
    const problemsIntervalMs = env.PROBLEMS_SYNC_MINUTES * 60_000;
    const driveIntervalMs = env.DRIVE_SYNC_MINUTES * 60_000;
    const reminderIntervalMs = env.REMINDER_CHECK_MINUTES * 60_000;

    if (now - lastRun.reminders >= reminderIntervalMs) {
      lastRun.reminders = now;
      await dispatchDueReminders(notifications).catch((err) =>
        logger.error({ err }, 'Reminder check failed'),
      );
    }

    if (now - lastRun.push >= 30_000) {
      lastRun.push = now;
      const pushSummary = await notifications
        .processPendingDeliveries({ limit: 50 })
        .catch((err) => {
          logger.error({ err }, 'Push delivery worker tick failed');
          return null;
        });
      if (pushSummary && !pushSummary.skipped && pushSummary.claimed > 0) {
        logger.info({ pushSummary }, 'Processed Web Push outbox batch');
      }
    }

    if (!authStatus.configured) {
      logger.debug(
        { mode: authStatus.mode, reason: authStatus.reason },
        'Google credentials not configured; skipping live sync tick.',
      );
      return;
    }

    try {
      const sheetsReader =
        env.GOOGLE_AUTH_MODE === 'public_csv'
          ? new PublicCsvSheetsReader()
          : env.GOOGLE_AUTH_MODE === 'api_key'
            ? new LiveGoogleSheetsReader(env.GOOGLE_API_KEY)
            : new LiveGoogleSheetsReader(createGoogleAuthClient(env));
      const driveReader =
        env.GOOGLE_AUTH_MODE === 'public_csv' || env.GOOGLE_AUTH_MODE === 'api_key'
          ? new PublicDriveFolderReader()
          : new LiveGoogleDriveReader(createGoogleAuthClient(env));

      if (now - lastRun.schedule >= scheduleIntervalMs) {
        lastRun.schedule = now;
        const integ = await prisma.externalIntegration.findUnique({
          where: { key: 'schedule-main' },
        });
        if (integ?.isEnabled && integ.sourceId && !integ.sourceId.startsWith('PLACEHOLDER_')) {
          const res = await syncService.syncSchedule({
            integrationKey: 'schedule-main',
            reader: sheetsReader,
            trigger: 'SCHEDULED',
            notifyUsers: true,
          });
          logger.info({ res, isPeak }, 'Scheduled schedule sync finished');
        }
      }

      const { weekday, isoDate } = getCairoWeekdayAndDate(env.SYNC_TIMEZONE);

      // 1) Weekly Saturday full reconciliation of Problem-Solving Schedule (Africa/Cairo)
      if (weekday === 'Saturday' && lastSaturdayReconcileDate !== isoDate) {
        const integ = await prisma.externalIntegration.findUnique({
          where: { key: 'problems-main' },
        });
        if (integ?.isEnabled && integ.sourceId && !integ.sourceId.startsWith('PLACEHOLDER_')) {
          lastSaturdayReconcileDate = isoDate;
          lastRun.problems = now;
          const res = await syncService.syncProblems({
            integrationKey: 'problems-main',
            reader: sheetsReader,
            trigger: 'SCHEDULED',
            reconciliationMode: 'WEEKLY_SATURDAY',
            notifyUsers: true,
          });
          logger.info({ res, isoDate, timezone: env.SYNC_TIMEZONE }, 'Saturday weekly problem-solving reconciliation finished');
        }
      } else if (
        // 2) Daily training-day synchronization of Problem-Solving Schedule (Sun–Thu in Africa/Cairo)
        isTrainingDayForProblems(env.SYNC_TIMEZONE) &&
        now - lastRun.problems >= problemsIntervalMs
      ) {
        lastRun.problems = now;
        const integ = await prisma.externalIntegration.findUnique({
          where: { key: 'problems-main' },
        });
        if (integ?.isEnabled && integ.sourceId && !integ.sourceId.startsWith('PLACEHOLDER_')) {
          const res = await syncService.syncProblems({
            integrationKey: 'problems-main',
            reader: sheetsReader,
            trigger: 'SCHEDULED',
            reconciliationMode: 'DAILY',
            notifyUsers: true,
          });
          logger.info({ res, weekday }, 'Daily training-day problem-solving sync finished');
        }
      }

      if (now - lastRun.drive >= driveIntervalMs) {
        lastRun.drive = now;
        const integ = await prisma.externalIntegration.findUnique({
          where: { key: 'drive-library' },
        });
        if (integ?.isEnabled && integ.sourceId && !integ.sourceId.startsWith('PLACEHOLDER_')) {
          const res = await syncService.syncDrive({
            integrationKey: 'drive-library',
            reader: driveReader,
            trigger: 'SCHEDULED',
          });
          logger.info({ res }, 'Scheduled Drive metadata sync finished');
        }
      }
    } catch (err) {
      logger.error({ err }, 'Worker sync tick encountered an error');
    }
  }

  logger.info(
    {
      timezone: env.SYNC_TIMEZONE,
      peakMinutes: env.SCHEDULE_SYNC_PEAK_MINUTES,
      normalMinutes: env.SCHEDULE_SYNC_NORMAL_MINUTES,
    },
    'CloudHub background worker started',
  );

  await tick();
  const interval = setInterval(() => void tick(), 60_000);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Stopping CloudHub worker...');
    running = false;
    clearInterval(interval);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Worker crashed');
  process.exit(1);
});
