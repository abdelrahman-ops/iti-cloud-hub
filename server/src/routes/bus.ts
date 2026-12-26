import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createBusConfirmationSchema, createBusRouteSchema } from '@cloudhub/validation';
import { requireAuth, requireRole, unlockAchievement } from '../lib/auth.js';

export async function registerBusRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/bus/routes', async () => {
    const routes = await prisma.busRoute.findMany({
      include: {
        lastConfirmedBy: { select: { id: true, nickname: true, avatar: true } },
        confirmations: {
          include: {
            user: { select: { id: true, nickname: true, avatar: true, title: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: { name: 'asc' },
    });
    return { ok: true, data: { routes } };
  });

  app.post('/bus/routes', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = createBusRouteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid bus route.', details: parsed.error.flatten() },
      });
    }

    const route = await prisma.busRoute.create({
      data: {
        name: parsed.data.name,
        departurePoint: parsed.data.departurePoint,
        destination: parsed.data.destination,
        scheduleTimes: parsed.data.scheduleTimes,
        bookingPortalUrl: parsed.data.bookingPortalUrl ?? null,
        bookingDeadlineNote: parsed.data.bookingDeadlineNote ?? null,
        statusNote: parsed.data.statusNote ?? null,
      },
    });
    return reply.status(201).send({ ok: true, data: { route } });
  });

  app.post('/bus/routes/:id/confirmations', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = createBusConfirmationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid confirmation status.' },
      });
    }

    const route = await prisma.busRoute.findUnique({ where: { id } });
    if (!route) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Bus route not found.' },
      });
    }

    const [confirmation] = await prisma.$transaction([
      prisma.busConfirmation.create({
        data: {
          routeId: id,
          userId: request.user!.id,
          status: parsed.data.status,
          note: parsed.data.note ?? null,
        },
        include: {
          user: { select: { id: true, nickname: true, avatar: true, title: true } },
        },
      }),
      prisma.busRoute.update({
        where: { id },
        data: {
          lastConfirmedAt: new Date(),
          lastConfirmedById: request.user!.id,
          statusNote: parsed.data.note ?? parsed.data.status,
        },
      }),
    ]);

    await unlockAchievement(prisma, request.user!.id, 'TEAM_PLAYER');

    return reply.status(201).send({ ok: true, data: { confirmation } });
  });
}
