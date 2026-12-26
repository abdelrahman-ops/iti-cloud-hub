import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { getEnv, getVapidStatus, type AppEnv } from '../config/index.js';
import { requireRole } from '../lib/auth.js';
import { createWebPushSender, type PushSenderFn } from '../lib/notifications.js';

const testRequestSchema = z
  .object({
    endpoint: z.string().url().max(2048).optional(),
  })
  .optional();

function getEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'unknown-host';
  }
}

/**
 * TEMPORARY DIAGNOSTIC ENDPOINT (safe to delete cleanly after verification).
 * Completely isolated from Notification, PushDeliveryJob, and business workflows.
 */
export async function registerAdminPushTestRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  envOverride?: AppEnv,
  pushSenderOverride?: PushSenderFn | null,
) {
  app.get('/admin/push-test/status', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const env = envOverride ?? getEnv();
    const vapid = getVapidStatus(env);
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: request.user!.id },
      select: { id: true, endpoint: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      ok: true,
      data: {
        vapidConfigured: vapid.configured,
        publicKey: vapid.publicKey,
        subjectConfigured: Boolean(vapid.subject),
        reason: vapid.reason,
        subscribedDevices: subscriptions.length,
        devices: subscriptions.map((s) => ({
          id: s.id,
          host: getEndpointHost(s.endpoint),
          createdAt: s.createdAt.toISOString(),
        })),
      },
    };
  });

  app.post(
    '/admin/push-test',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      if (!requireRole(request, reply, ['ADMIN'])) return;

      const parsedBody = testRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.status(400).send({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request payload.',
          },
        });
      }

      const env = envOverride ?? getEnv();
      const vapid = getVapidStatus(env);
      if (!vapid.configured) {
        return reply.status(400).send({
          ok: false,
          error: {
            code: 'VAPID_NOT_CONFIGURED',
            message:
              vapid.reason ||
              'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT must be configured.',
          },
        });
      }

      const sender =
        pushSenderOverride !== undefined ? pushSenderOverride : createWebPushSender(env);
      if (!sender) {
        return reply.status(500).send({
          ok: false,
          error: {
            code: 'PUSH_SENDER_UNAVAILABLE',
            message: 'Web Push sender could not be initialized with current VAPID credentials.',
          },
        });
      }

      const requestedEndpoint = parsedBody.data?.endpoint;
      const subscriptions = await prisma.pushSubscription.findMany({
        where: {
          userId: request.user!.id,
          ...(requestedEndpoint ? { endpoint: requestedEndpoint } : {}),
        },
      });

      if (subscriptions.length === 0) {
        return reply.status(400).send({
          ok: false,
          error: {
            code: 'NO_SUBSCRIPTIONS',
            message: requestedEndpoint
              ? 'This browser device is not registered in the database yet. Click Enable Push first.'
              : 'No active push subscriptions found for your administrator account.',
          },
        });
      }

      const testId = randomUUID();
      const timestamp = new Date().toISOString();
      const payload = {
        title: 'CloudHub Push Test',
        body: `Your browser successfully received a real push notification from CloudHub. (${timestamp} · ${testId.slice(0, 8)})`,
        url: '/',
        tag: `cloudhub-push-test-${testId}`,
      };

      let sent = 0;
      let failed = 0;
      let expiredRemoved = 0;
      const attempts: Array<{
        host: string;
        outcome: 'SENT' | 'EXPIRED_REMOVED' | 'FAILED';
        statusCode?: number;
        error?: string;
      }> = [];

      for (const sub of subscriptions) {
        if (!sub.endpoint.startsWith('https://') || !sub.p256dh || !sub.auth) {
          failed += 1;
          attempts.push({
            host: getEndpointHost(sub.endpoint),
            outcome: 'FAILED',
            error: 'Stored subscription is malformed or missing HTTPS endpoint/keys.',
          });
          continue;
        }

        const result = await sender(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );

        if (result.ok) {
          sent += 1;
          attempts.push({
            host: getEndpointHost(sub.endpoint),
            outcome: 'SENT',
            statusCode: result.statusCode ?? 201,
          });
        } else if (result.statusCode === 404 || result.statusCode === 410) {
          expiredRemoved += 1;
          await prisma.pushSubscription.deleteMany({
            where: { id: sub.id, userId: request.user!.id },
          });
          attempts.push({
            host: getEndpointHost(sub.endpoint),
            outcome: 'EXPIRED_REMOVED',
            statusCode: result.statusCode,
            error: 'Subscription expired or revoked by browser push service (removed from database).',
          });
        } else {
          failed += 1;
          attempts.push({
            host: getEndpointHost(sub.endpoint),
            outcome: 'FAILED',
            statusCode: result.statusCode,
            error: result.error ?? 'Push service rejected delivery.',
          });
        }
      }

      request.log.info(
        {
          testId,
          userId: request.user!.id,
          attempted: subscriptions.length,
          sent,
          failed,
          expiredRemoved,
        },
        'Admin standalone push test completed',
      );

      if (sent === 0) {
        return reply.status(502).send({
          ok: false,
          error: {
            code: 'PUSH_DELIVERY_FAILED',
            message:
              expiredRemoved > 0
                ? 'Stored push subscription had expired (HTTP 404/410) and was removed. Re-enable push on this device and retry.'
                : attempts[0]?.error || 'Push service rejected the test notification.',
          },
          data: {
            testId,
            timestamp,
            attempted: subscriptions.length,
            sent,
            failed,
            expiredRemoved,
            attempts,
          },
        });
      }

      return {
        ok: true,
        data: {
          testId,
          timestamp,
          attempted: subscriptions.length,
          sent,
          failed,
          expiredRemoved,
          attempts,
        },
      };
    },
  );
}
