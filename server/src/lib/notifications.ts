import type { PrismaClient, NotificationPreference, Prisma } from '@prisma/client';
import * as webpush from 'web-push';
import { getEnv, getVapidStatus, type AppEnv } from '../config/index.js';

export type NotificationType =
  | 'SCHEDULE_CHANGE'
  | 'ANNOUNCEMENT'
  | 'EXAM_REMINDER'
  | 'REMINDER'
  | 'PROBLEM_DEADLINE'
  | 'TASK_REMINDER'
  | 'DAILY_GRIND'
  | 'NEW_MATERIAL'
  | 'COMMUNITY_REPLY';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

export interface PushSendResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export type PushSenderFn = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: PushPayload,
) => Promise<PushSendResult>;

const PREFERENCE_FIELD_BY_TYPE: Partial<
  Record<NotificationType, keyof Omit<NotificationPreference, 'id' | 'userId' | 'updatedAt'>>
> = {
  SCHEDULE_CHANGE: 'scheduleChanges',
  ANNOUNCEMENT: 'announcements',
  EXAM_REMINDER: 'examReminders',
  REMINDER: 'examReminders',
  PROBLEM_DEADLINE: 'problemDeadlines',
  TASK_REMINDER: 'problemDeadlines',
  DAILY_GRIND: 'problemDeadlines',
  NEW_MATERIAL: 'announcements',
  COMMUNITY_REPLY: 'communityReplies',
};

export function computeBackoffMs(attempts: number): number {
  const baseMs = 60_000; // 1 minute
  const maxMs = 6 * 60 * 60_000; // 6 hours cap
  const exp = Math.max(0, attempts - 1);
  return Math.min(baseMs * Math.pow(2, exp), maxMs);
}

export function isUserAllowedForType(
  pref: NotificationPreference | null | undefined,
  type: NotificationType,
): boolean {
  if (!pref) return true;
  const field = PREFERENCE_FIELD_BY_TYPE[type];
  if (!field) return true;
  return Boolean(pref[field]);
}

export function createWebPushSender(env: AppEnv): PushSenderFn | null {
  const status = getVapidStatus(env);
  if (!status.configured || !status.publicKey || !status.subject) {
    return null;
  }

  webpush.setVapidDetails(status.subject, status.publicKey, env.VAPID_PRIVATE_KEY.trim());

  return async (subscription, payload) => {
    try {
      const res = await webpush.sendNotification(subscription, JSON.stringify(payload), {
        TTL: 60 * 60 * 24,
      });
      return { ok: true, statusCode: res.statusCode };
    } catch (err: unknown) {
      const e = err as { statusCode?: number; message?: string; body?: string };
      return {
        ok: false,
        statusCode: e?.statusCode,
        error: (e?.body || e?.message || 'Push delivery failed').slice(0, 400),
      };
    }
  };
}

export interface DispatchInput {
  userIds: string[];
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
  metadata?: Prisma.InputJsonValue;
  /** Optional stable prefix used to build per-user `dedupeKey` (`${dedupeKeyPrefix}:${userId}`). */
  dedupeKeyPrefix?: string;
}

export interface DeliveryRunSummary {
  skipped: boolean;
  reason?: string;
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  expired: number;
}

export class NotificationService {
  private readonly prisma: PrismaClient;
  private readonly customSender?: PushSenderFn | null;

  constructor(prisma: PrismaClient, opts?: { pushSender?: PushSenderFn | null }) {
    this.prisma = prisma;
    this.customSender = opts?.pushSender;
  }

  /**
   * Persist in-app notifications first (idempotently via dedupeKey when provided),
   * honoring user preferences, and enqueue PushDeliveryJob outbox rows for every
   * active device subscription belonging to those users.
   * Never blocks on external push providers.
   */
  async dispatch(input: DispatchInput): Promise<{ notificationsCreated: number; jobsQueued: number }> {
    const uniqueUserIds = Array.from(new Set(input.userIds.filter(Boolean)));
    if (uniqueUserIds.length === 0) {
      return { notificationsCreated: 0, jobsQueued: 0 };
    }

    const prefs = await this.prisma.notificationPreference.findMany({
      where: { userId: { in: uniqueUserIds } },
    });
    const prefByUser = new Map(prefs.map((p) => [p.userId, p]));
    const allowedUserIds = uniqueUserIds.filter((uid) => isUserAllowedForType(prefByUser.get(uid), input.type));

    if (allowedUserIds.length === 0) {
      return { notificationsCreated: 0, jobsQueued: 0 };
    }

    let notificationsCreated = 0;
    const createdNotifications: Array<{ id: string; userId: string }> = [];

    for (const userId of allowedUserIds) {
      const dedupeKey = input.dedupeKeyPrefix ? `${input.dedupeKeyPrefix}:${userId}` : null;
      if (dedupeKey) {
        const existing = await this.prisma.notification.findUnique({
          where: { dedupeKey },
          select: { id: true },
        });
        if (existing) continue;
      }

      try {
        const created = await this.prisma.notification.create({
          data: {
            userId,
            type: input.type,
            title: input.title,
            body: input.body,
            link: input.link ?? null,
            dedupeKey,
            metadata: input.metadata ?? {},
          },
          select: { id: true, userId: true },
        });
        notificationsCreated += 1;
        createdNotifications.push(created);
      } catch (err: unknown) {
        // Ignore unique constraint collision under concurrent dispatch
        const code = (err as { code?: string })?.code;
        if (code !== 'P2002') throw err;
      }
    }

    if (createdNotifications.length === 0) {
      return { notificationsCreated: 0, jobsQueued: 0 };
    }

    const notifiedUserIds = Array.from(new Set(createdNotifications.map((n) => n.userId)));
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: { in: notifiedUserIds } },
      select: { id: true, userId: true },
    });

    if (subscriptions.length === 0) {
      return { notificationsCreated, jobsQueued: 0 };
    }

    const subsByUser = new Map<string, string[]>();
    for (const sub of subscriptions) {
      const arr = subsByUser.get(sub.userId) ?? [];
      arr.push(sub.id);
      subsByUser.set(sub.userId, arr);
    }

    const jobRows: Array<{
      notificationId: string;
      subscriptionId: string;
      userId: string;
    }> = [];

    for (const notif of createdNotifications) {
      for (const subId of subsByUser.get(notif.userId) ?? []) {
        jobRows.push({
          notificationId: notif.id,
          subscriptionId: subId,
          userId: notif.userId,
        });
      }
    }

    if (jobRows.length === 0) {
      return { notificationsCreated, jobsQueued: 0 };
    }

    const queued = await this.prisma.pushDeliveryJob.createMany({
      data: jobRows,
      skipDuplicates: true,
    });

    return { notificationsCreated, jobsQueued: queued.count };
  }

  /**
   * Fan out to all cohort members (optionally excluding the actor).
   */
  async dispatchToCohort(
    input: Omit<DispatchInput, 'userIds'> & { excludeUserId?: string },
  ): Promise<{ notificationsCreated: number; jobsQueued: number }> {
    const users = await this.prisma.user.findMany({
      where: input.excludeUserId ? { id: { not: input.excludeUserId } } : undefined,
      select: { id: true },
    });
    return this.dispatch({
      userIds: users.map((u) => u.id),
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link,
      metadata: input.metadata,
      dedupeKeyPrefix: input.dedupeKeyPrefix,
    });
  }

  /**
   * Process pending Web Push outbox jobs asynchronously inside the worker.
   * Atomically claims rows via status transition to PROCESSING, sends via web-push,
   * cleans up 404/410 subscriptions, and applies bounded exponential backoff on errors.
   */
  async processPendingDeliveries(opts?: {
    limit?: number;
    now?: Date;
  }): Promise<DeliveryRunSummary> {
    const sender =
      this.customSender !== undefined ? this.customSender : createWebPushSender(getEnv());

    if (!sender) {
      const vapid = getVapidStatus(getEnv());
      return {
        skipped: true,
        reason: vapid.reason ?? 'VAPID not configured.',
        claimed: 0,
        sent: 0,
        retried: 0,
        failed: 0,
        expired: 0,
      };
    }

    const now = opts?.now ?? new Date();
    const limit = opts?.limit ?? 50;

    const candidates = await this.prisma.pushDeliveryJob.findMany({
      where: {
        OR: [
          { status: 'QUEUED', nextAttemptAt: { lte: now } },
          { status: 'FAILED', nextAttemptAt: { lte: now } },
        ],
      },
      orderBy: { nextAttemptAt: 'asc' },
      take: limit,
      select: { id: true, attempts: true, maxAttempts: true },
    });

    const summary: DeliveryRunSummary = {
      skipped: false,
      claimed: 0,
      sent: 0,
      retried: 0,
      failed: 0,
      expired: 0,
    };

    for (const candidate of candidates) {
      if (candidate.attempts >= candidate.maxAttempts) continue;

      // Atomic claim prevents duplicate processing across concurrent workers
      const claim = await this.prisma.pushDeliveryJob.updateMany({
        where: {
          id: candidate.id,
          status: { in: ['QUEUED', 'FAILED'] },
          nextAttemptAt: { lte: now },
        },
        data: {
          status: 'PROCESSING',
          attempts: { increment: 1 },
        },
      });
      if (claim.count === 0) continue;
      summary.claimed += 1;

      const job = await this.prisma.pushDeliveryJob.findUnique({
        where: { id: candidate.id },
        include: {
          notification: { select: { title: true, body: true, link: true, type: true } },
          subscription: { select: { id: true, endpoint: true, p256dh: true, auth: true } },
        },
      });
      if (!job) continue;

      const result = await sender(
        {
          endpoint: job.subscription.endpoint,
          keys: { p256dh: job.subscription.p256dh, auth: job.subscription.auth },
        },
        {
          title: job.notification.title,
          body: job.notification.body,
          url: job.notification.link || '/notifications',
          tag: job.notification.type,
        },
      );

      if (result.ok) {
        await this.prisma.pushDeliveryJob.update({
          where: { id: job.id },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            lastStatusCode: result.statusCode ?? 201,
            lastError: null,
          },
        });
        summary.sent += 1;
        continue;
      }

      const code = result.statusCode;
      if (code === 404 || code === 410) {
        await this.prisma.pushDeliveryJob.update({
          where: { id: job.id },
          data: {
            status: 'EXPIRED',
            lastStatusCode: code,
            lastError: result.error ?? 'Subscription expired or gone',
          },
        });
        await this.prisma.pushSubscription
          .delete({ where: { id: job.subscription.id } })
          .catch(() => {});
        summary.expired += 1;
        continue;
      }

      const exhausted = job.attempts >= job.maxAttempts;
      const nextAttemptAt = new Date(now.getTime() + computeBackoffMs(job.attempts));
      await this.prisma.pushDeliveryJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          lastStatusCode: code ?? null,
          lastError: result.error ?? 'Transient delivery error',
          nextAttemptAt: exhausted ? new Date(now.getTime() + 365 * 24 * 60 * 60_000) : nextAttemptAt,
        },
      });
      if (exhausted) {
        summary.failed += 1;
      } else {
        summary.retried += 1;
      }
    }

    return summary;
  }
}
