import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createReportSchema, resolveReportSchema } from '@cloudhub/validation';
import { requireAuth, requireRole } from '../lib/auth.js';

export async function registerReportRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.post('/reports', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createReportSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid report payload.' },
      });
    }

    const report = await prisma.report.create({
      data: {
        reporterId: request.user!.id,
        targetType: parsed.data.targetType,
        targetId: parsed.data.targetId,
        reason: parsed.data.reason,
        details: parsed.data.details ?? null,
      },
    });
    return reply.status(201).send({ ok: true, data: { report } });
  });

  app.get('/reports', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const reports = await prisma.report.findMany({
      include: {
        reporter: { select: { id: true, nickname: true, avatar: true } },
        resolvedBy: { select: { id: true, nickname: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
    return { ok: true, data: { reports } };
  });

  app.patch('/reports/:id', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { id } = request.params as { id: string };
    const parsed = resolveReportSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid status.' },
      });
    }

    const updated = await prisma.report.update({
      where: { id },
      data: {
        status: parsed.data.status,
        resolvedById: request.user!.id,
      },
    });
    return { ok: true, data: { report: updated } };
  });
}
