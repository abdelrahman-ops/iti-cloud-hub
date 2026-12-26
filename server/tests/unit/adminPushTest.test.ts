import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { getEnv } from '../../src/config/index.js';
import { buildApp } from '../../src/app.js';
import { registerAdminPushTestRoutes } from '../../src/routes/adminPushTest.js';
import type { PushSenderFn } from '../../src/lib/notifications.js';

function createMockPrisma(opts?: {
  subscriptions?: Array<{
    id: string;
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    createdAt: Date;
  }>;
  userRole?: string;
}) {
  const subs = [...(opts?.subscriptions ?? [])];
  const notificationCreate = vi.fn();
  const pushJobCreate = vi.fn();

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([1]),
    externalIntegration: { findMany: vi.fn().mockResolvedValue([]) },
    session: {
      findUnique: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => {
        if (where.id === 'sess-admin' || where.id === 'sess-student') {
          return {
            id: where.id,
            expiresAt: new Date(Date.now() + 3600_000),
            user: {
              id: where.id === 'sess-admin' ? 'admin-1' : 'student-1',
              nickname: where.id === 'sess-admin' ? 'Abdelrahman' : 'Student',
              avatar: 'terminal',
              role: opts?.userRole ?? (where.id === 'sess-admin' ? 'ADMIN' : 'STUDENT'),
              trackTitle: 'Cloud Engineer',
              favoriteTech: 'Linux',
              bio: null,
              cohortMemberId: null,
              recoveryCodeHash: 'hash',
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          };
        }
        return null;
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    pushSubscription: {
      findMany: vi.fn().mockImplementation(async ({ where }: { where: { userId: string; endpoint?: string } }) =>
        subs.filter(
          (s) => s.userId === where.userId && (!where.endpoint || s.endpoint === where.endpoint),
        ),
      ),
      deleteMany: vi.fn().mockImplementation(async ({ where }: { where: { id?: string; userId: string } }) => {
        let count = 0;
        for (let i = subs.length - 1; i >= 0; i -= 1) {
          if (subs[i].userId === where.userId && (!where.id || subs[i].id === where.id)) {
            subs.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      }),
    },
    notification: { create: notificationCreate },
    pushDeliveryJob: { create: pushJobCreate },
  } as unknown as PrismaClient;

  return { prisma, subs, notificationCreate, pushJobCreate };
}

describe('Temporary Isolated Admin Push Test', () => {
  const configuredEnv = getEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/cloudhub_test',
    SESSION_SECRET: 'test-session-secret-minimum-32-chars-long',
    VAPID_PUBLIC_KEY: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8',
    VAPID_PRIVATE_KEY: 'super-secret-vapid-private-key-value',
    VAPID_SUBJECT: 'mailto:admin@cloudhub.local',
  });

  it('blocks unauthenticated and non-admin requests', async () => {
    const { prisma } = createMockPrisma();
    const app = await buildApp({ prisma, env: configuredEnv });

    const unauthStatus = await app.inject({ method: 'GET', url: '/api/v1/admin/push-test/status' });
    expect(unauthStatus.statusCode).toBe(401);

    const unauthPost = await app.inject({ method: 'POST', url: '/api/v1/admin/push-test', payload: {} });
    expect(unauthPost.statusCode).toBe(401);

    // Non-admin route check with injected student user
    const studentApp = Fastify();
    studentApp.addHook('onRequest', async (req) => {
      req.user = { id: 'student-1', nickname: 'Student', role: 'STUDENT' } as never;
    });
    await registerAdminPushTestRoutes(studentApp, prisma, configuredEnv);

    const forbidden = await studentApp.inject({ method: 'POST', url: '/admin/push-test', payload: {} });
    expect(forbidden.statusCode).toBe(403);
    await app.close();
    await studentApp.close();
  });

  it('returns clear error when VAPID credentials are missing', async () => {
    const { prisma } = createMockPrisma();
    const missingVapidEnv = getEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://u:p@localhost:5432/cloudhub_test',
      SESSION_SECRET: 'test-session-secret-minimum-32-chars-long',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      VAPID_SUBJECT: '',
    });

    const app = Fastify();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'admin-1', nickname: 'Abdelrahman', role: 'ADMIN' } as never;
    });
    await registerAdminPushTestRoutes(app, prisma, missingVapidEnv);

    const res = await app.inject({ method: 'POST', url: '/admin/push-test', payload: {} });
    expect(res.statusCode).toBe(400);
    const json = res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('VAPID_NOT_CONFIGURED');
    await app.close();
  });

  it('returns clear error when admin has no active subscription', async () => {
    const { prisma } = createMockPrisma({ subscriptions: [] });
    const sender: PushSenderFn = vi.fn();

    const app = Fastify();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'admin-1', nickname: 'Abdelrahman', role: 'ADMIN' } as never;
    });
    await registerAdminPushTestRoutes(app, prisma, configuredEnv, sender);

    const res = await app.inject({ method: 'POST', url: '/admin/push-test', payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('NO_SUBSCRIPTIONS');
    expect(sender).not.toHaveBeenCalled();
    await app.close();
  });

  it('sends real push payload via Web Push sender without creating Notification/PushDeliveryJob rows or leaking secrets', async () => {
    const secretEndpoint = 'https://fcm.googleapis.com/fcm/send/secret-device-token-12345';
    const { prisma, notificationCreate, pushJobCreate } = createMockPrisma({
      subscriptions: [
        {
          id: 'sub-1',
          userId: 'admin-1',
          endpoint: secretEndpoint,
          p256dh: 'secret-p256dh-key',
          auth: 'secret-auth-key',
          createdAt: new Date(),
        },
      ],
    });

    const sender = vi.fn<PushSenderFn>().mockResolvedValue({ ok: true, statusCode: 201 });

    const app = Fastify();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'admin-1', nickname: 'Abdelrahman', role: 'ADMIN' } as never;
    });
    await registerAdminPushTestRoutes(app, prisma, configuredEnv, sender);

    const res = await app.inject({
      method: 'POST',
      url: '/admin/push-test',
      payload: { endpoint: secretEndpoint },
    });

    expect(res.statusCode).toBe(200);
    const bodyText = res.body;
    const json = res.json();
    expect(json.ok).toBe(true);
    expect(json.data.sent).toBe(1);
    expect(json.data.attempted).toBe(1);
    expect(json.data.attempts[0]).toEqual({
      host: 'fcm.googleapis.com',
      outcome: 'SENT',
      statusCode: 201,
    });

    // Verify no secrets leaked
    expect(bodyText).not.toContain('secret-p256dh-key');
    expect(bodyText).not.toContain('secret-auth-key');
    expect(bodyText).not.toContain('secret-device-token-12345');
    expect(bodyText).not.toContain('super-secret-vapid-private-key-value');

    // Verify real sender payload
    expect(sender).toHaveBeenCalledTimes(1);
    const [subArg, payloadArg] = sender.mock.calls[0];
    expect(subArg.endpoint).toBe(secretEndpoint);
    expect(payloadArg.title).toBe('CloudHub Push Test');
    expect(payloadArg.body).toContain('Your browser successfully received a real push notification from CloudHub.');
    expect(payloadArg.url).toBe('/');

    // Verify zero coupling to Notification / PushDeliveryJob
    expect(notificationCreate).not.toHaveBeenCalled();
    expect(pushJobCreate).not.toHaveBeenCalled();
    await app.close();
  });

  it('removes expired subscriptions (HTTP 410) and returns actionable error', async () => {
    const { prisma, subs } = createMockPrisma({
      subscriptions: [
        {
          id: 'sub-expired',
          userId: 'admin-1',
          endpoint: 'https://fcm.googleapis.com/fcm/send/expired-token',
          p256dh: 'p256',
          auth: 'auth',
          createdAt: new Date(),
        },
      ],
    });
    const sender = vi.fn<PushSenderFn>().mockResolvedValue({
      ok: false,
      statusCode: 410,
      error: 'Gone',
    });

    const app = Fastify();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'admin-1', nickname: 'Abdelrahman', role: 'ADMIN' } as never;
    });
    await registerAdminPushTestRoutes(app, prisma, configuredEnv, sender);

    const res = await app.inject({ method: 'POST', url: '/admin/push-test', payload: {} });
    expect(res.statusCode).toBe(502);
    const json = res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('PUSH_DELIVERY_FAILED');
    expect(json.data.expiredRemoved).toBe(1);
    expect(subs.length).toBe(0);
    await app.close();
  });
});
