import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { getEnv, getVapidStatus } from '../../src/config/index.js';
import {
  NotificationService,
  computeBackoffMs,
  isUserAllowedForType,
} from '../../src/lib/notifications.js';

function createMockPrisma(seed?: {
  prefs?: Array<Record<string, unknown>>;
  subs?: Array<{ id: string; userId: string; endpoint: string; p256dh: string; auth: string }>;
}) {
  const notifications: Array<Record<string, unknown>> = [];
  const subs = [...(seed?.subs ?? [])];
  const jobs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const prisma = {
    notificationPreference: {
      findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) =>
        (seed?.prefs ?? []).filter((p) => where.userId.in.includes(p.userId as string)),
      ),
    },
    notification: {
      findUnique: vi.fn(async ({ where }: { where: { dedupeKey?: string } }) =>
        notifications.find((n) => where.dedupeKey && n.dedupeKey === where.dedupeKey) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (data.dedupeKey && notifications.some((n) => n.dedupeKey === data.dedupeKey)) {
          const err = new Error('Unique constraint') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row = { id: `notif-${seq++}`, ...data };
        notifications.push(row);
        return { id: row.id, userId: row.userId };
      }),
    },
    pushSubscription: {
      findMany: vi.fn(async ({ where }: { where: { userId: { in: string[] } } }) =>
        subs
          .filter((s) => where.userId.in.includes(s.userId))
          .map((s) => ({ id: s.id, userId: s.userId })),
      ),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = subs.findIndex((s) => s.id === where.id);
        if (idx >= 0) subs.splice(idx, 1);
      }),
    },
    pushDeliveryJob: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        let count = 0;
        for (const d of data) {
          const exists = jobs.some(
            (j) => j.notificationId === d.notificationId && j.subscriptionId === d.subscriptionId,
          );
          if (!exists) {
            jobs.push({
              id: `job-${seq++}`,
              status: 'QUEUED',
              attempts: 0,
              maxAttempts: 3,
              nextAttemptAt: new Date(0),
              ...d,
            });
            count += 1;
          }
        }
        return { count };
      }),
      findMany: vi.fn(async ({ where }: { where: { OR: Array<{ status: string; nextAttemptAt: { lte: Date } }> } }) => {
        const now = where.OR[0].nextAttemptAt.lte.getTime();
        return jobs.filter(
          (j) =>
            (j.status === 'QUEUED' || j.status === 'FAILED') &&
            (j.nextAttemptAt as Date).getTime() <= now,
        );
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; status: { in: string[] } }; data: { status: string; attempts: { increment: number } } }) => {
        const job = jobs.find((j) => j.id === where.id && where.status.in.includes(j.status as string));
        if (!job) return { count: 0 };
        job.status = data.status;
        job.attempts = (job.attempts as number) + data.attempts.increment;
        return { count: 1 };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const job = jobs.find((j) => j.id === where.id);
        if (!job) return null;
        const notification = notifications.find((n) => n.id === job.notificationId);
        const subscription = subs.find((s) => s.id === job.subscriptionId);
        if (!notification || !subscription) return null;
        return { ...job, notification, subscription };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const job = jobs.find((j) => j.id === where.id);
        if (job) Object.assign(job, data);
        return job;
      }),
    },
    user: {
      findMany: vi.fn(async () => [{ id: 'u1' }, { id: 'u2' }]),
    },
  };

  return { prisma: prisma as unknown as PrismaClient, notifications, subs, jobs };
}

describe('VAPID configuration', () => {
  it('disables push gracefully when keys are missing', () => {
    const env = getEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      VAPID_SUBJECT: '',
    });
    const status = getVapidStatus(env);
    expect(status.configured).toBe(false);
    expect(status.publicKey).toBeNull();
    expect(status.reason).toBeTruthy();
  });

  it('rejects partial configuration (missing private key)', () => {
    const env = getEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      VAPID_PUBLIC_KEY: 'pub-only',
      VAPID_PRIVATE_KEY: '',
      VAPID_SUBJECT: 'mailto:admin@example.com',
    });
    expect(getVapidStatus(env).configured).toBe(false);
  });

  it('rejects invalid subject format', () => {
    const env = getEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      VAPID_SUBJECT: 'admin@example.com',
    });
    expect(getVapidStatus(env).configured).toBe(false);
  });

  it('enables push with valid keys without exposing private key', () => {
    const env = getEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      VAPID_PUBLIC_KEY: 'pub-key-123',
      VAPID_PRIVATE_KEY: 'super-secret-private-key',
      VAPID_SUBJECT: 'mailto:admin@example.com',
    });
    const status = getVapidStatus(env);
    expect(status.configured).toBe(true);
    expect(status.publicKey).toBe('pub-key-123');
    expect(JSON.stringify(status)).not.toContain('super-secret-private-key');
  });
});

describe('backoff and preferences', () => {
  it('computes bounded exponential backoff', () => {
    expect(computeBackoffMs(1)).toBe(60_000);
    expect(computeBackoffMs(2)).toBe(120_000);
    expect(computeBackoffMs(3)).toBe(240_000);
    expect(computeBackoffMs(20)).toBe(6 * 60 * 60_000);
  });

  it('respects notification preferences and defaults to true when unset', () => {
    expect(isUserAllowedForType(null, 'SCHEDULE_CHANGE')).toBe(true);
    expect(
      isUserAllowedForType(
        {
          id: 'p1',
          userId: 'u1',
          scheduleChanges: false,
          announcements: true,
          examReminders: true,
          problemDeadlines: true,
          communityReplies: false,
          updatedAt: new Date(),
        },
        'SCHEDULE_CHANGE',
      ),
    ).toBe(false);
  });
});

describe('NotificationService', () => {
  it('fans out to multiple devices per user, honors preferences, and deduplicates events', async () => {
    const mock = createMockPrisma({
      prefs: [{ userId: 'u2', scheduleChanges: false, announcements: true }],
      subs: [
        { id: 's1', userId: 'u1', endpoint: 'https://push/1', p256dh: 'k1', auth: 'a1' },
        { id: 's2', userId: 'u1', endpoint: 'https://push/2', p256dh: 'k2', auth: 'a2' },
        { id: 's3', userId: 'u2', endpoint: 'https://push/3', p256dh: 'k3', auth: 'a3' },
      ],
    });
    const svc = new NotificationService(mock.prisma, { pushSender: null });

    const first = await svc.dispatch({
      userIds: ['u1', 'u1', 'u2'],
      type: 'SCHEDULE_CHANGE',
      title: 'Schedule updated',
      body: '1 change',
      dedupeKeyPrefix: 'schedule:v2',
    });
    expect(first.notificationsCreated).toBe(1); // u2 opted out
    expect(first.jobsQueued).toBe(2); // u1 has 2 devices

    // Duplicate event must create 0 new notifications and 0 jobs
    const duplicate = await svc.dispatch({
      userIds: ['u1', 'u2'],
      type: 'SCHEDULE_CHANGE',
      title: 'Schedule updated',
      body: '1 change',
      dedupeKeyPrefix: 'schedule:v2',
    });
    expect(duplicate.notificationsCreated).toBe(0);
    expect(duplicate.jobsQueued).toBe(0);
  });

  it('delivers queued jobs, deletes expired 410 subscriptions, and retries transient errors', async () => {
    const mock = createMockPrisma({
      subs: [
        { id: 's-ok', userId: 'u1', endpoint: 'https://push/ok', p256dh: 'k1', auth: 'a1' },
        { id: 's-gone', userId: 'u1', endpoint: 'https://push/gone', p256dh: 'k2', auth: 'a2' },
        { id: 's-err', userId: 'u1', endpoint: 'https://push/err', p256dh: 'k3', auth: 'a3' },
      ],
    });
    const sender = vi.fn(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith('/ok')) return { ok: true, statusCode: 201 };
      if (sub.endpoint.endsWith('/gone')) return { ok: false, statusCode: 410, error: 'Gone' };
      return { ok: false, statusCode: 503, error: 'Service unavailable' };
    });

    const svc = new NotificationService(mock.prisma, { pushSender: sender });
    await svc.dispatch({
      userIds: ['u1'],
      type: 'ANNOUNCEMENT',
      title: 'Hi',
      body: 'Test',
    });

    const res = await svc.processPendingDeliveries({ limit: 10, now: new Date(1000) });
    expect(res.skipped).toBe(false);
    expect(res.claimed).toBe(3);
    expect(res.sent).toBe(1);
    expect(res.expired).toBe(1);
    expect(res.retried).toBe(1);
    // Expired 410 subscription must be removed
    expect(mock.subs.some((s) => s.id === 's-gone')).toBe(false);
    // Failed transient job must have nextAttemptAt moved into the future
    const errJob = mock.jobs.find((j) => j.subscriptionId === 's-err');
    expect(errJob?.status).toBe('FAILED');
    expect((errJob?.nextAttemptAt as Date).getTime()).toBeGreaterThan(1000);
  });

  it('skips delivery gracefully when pushSender is null (no VAPID keys)', async () => {
    const mock = createMockPrisma();
    const svc = new NotificationService(mock.prisma, { pushSender: null });
    const res = await svc.processPendingDeliveries();
    expect(res.skipped).toBe(true);
    expect(res.claimed).toBe(0);
  });
});
