import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { updateNotificationPrefsSchema } from '@cloudhub/validation';
import { requireAuth } from '../lib/auth.js';

export async function registerNotificationRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/notifications', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const notifications = await prisma.notification.findMany({
      where: { userId: request.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const unreadCount = await prisma.notification.count({
      where: { userId: request.user!.id, isRead: false },
    });
    return { ok: true, data: { notifications, unreadCount } };
  });

  app.patch('/notifications/:id/read', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    await prisma.notification.updateMany({
      where: { id, userId: request.user!.id },
      data: { isRead: true },
    });
    return { ok: true, data: { read: true } };
  });

  app.post('/notifications/read-all', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    await prisma.notification.updateMany({
      where: { userId: request.user!.id, isRead: false },
      data: { isRead: true },
    });
    return { ok: true, data: { readAll: true } };
  });

  app.get('/notifications/preferences', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const prefs = await prisma.notificationPreference.upsert({
      where: { userId: request.user!.id },
      update: {},
      create: { userId: request.user!.id },
    });
    return { ok: true, data: { preferences: prefs } };
  });

  app.patch('/notifications/preferences', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = updateNotificationPrefsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid notification preferences.' },
      });
    }

    const prefs = await prisma.notificationPreference.upsert({
      where: { userId: request.user!.id },
      update: parsed.data,
      create: { userId: request.user!.id, ...parsed.data },
    });
    return { ok: true, data: { preferences: prefs } };
  });
}
