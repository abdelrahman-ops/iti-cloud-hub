import type { FastifyInstance } from 'fastify';
import type { PrismaClient, VerificationLevel } from '@prisma/client';
import { createAnnouncementSchema } from '@cloudhub/validation';
import { requireAuth, requireRole } from '../lib/auth.js';
import { NotificationService } from '../lib/notifications.js';

export async function registerAnnouncementRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/announcements', async (request) => {
    const query = request.query as { verification?: string; category?: string };
    const announcements = await prisma.announcement.findMany({
      where: {
        verification:
          query.verification && query.verification !== 'ALL'
            ? (query.verification as VerificationLevel)
            : undefined,
        category: query.category && query.category !== 'ALL' ? query.category : undefined,
      },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
        confirmedBy: { select: { id: true, nickname: true, avatar: true, role: true } },
      },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
    });
    return { ok: true, data: { announcements } };
  });

  app.post('/announcements', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createAnnouncementSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid announcement.', details: parsed.error.flatten() },
      });
    }

    const role = request.user!.role;
    // Enforce verification trust rules on backend: regular members can NEVER post OFFICIAL
    let verification: VerificationLevel = 'COMMUNITY_REPORT';
    let pinned = false;
    if (role === 'ADMIN') {
      verification = parsed.data.verification ?? 'OFFICIAL';
      pinned = Boolean(parsed.data.pinned);
    } else if (role === 'MODERATOR') {
      verification =
        parsed.data.verification === 'COMMUNITY_REPORT'
          ? 'COMMUNITY_REPORT'
          : 'MODERATOR_CONFIRMED';
      pinned = Boolean(parsed.data.pinned);
    }

    const created = await prisma.announcement.create({
      data: {
        title: parsed.data.title,
        body: parsed.data.body,
        category: parsed.data.category,
        priority: parsed.data.priority,
        verification,
        pinned,
        authorId: request.user!.id,
        confirmedById: verification !== 'COMMUNITY_REPORT' ? request.user!.id : null,
      },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
      },
    });

    // Notify cohort members on OFFICIAL / MODERATOR_CONFIRMED announcements via centralized service
    if (verification !== 'COMMUNITY_REPORT') {
      const notifications = new NotificationService(prisma);
      await notifications.dispatchToCohort({
        excludeUserId: request.user!.id,
        type: 'ANNOUNCEMENT',
        title: created.title,
        body: created.body.slice(0, 140),
        link: '/announcements',
        dedupeKeyPrefix: `announcement:${created.id}`,
        metadata: { announcementId: created.id, verification: created.verification },
      });
    }

    return reply.status(201).send({ ok: true, data: { announcement: created } });
  });

  app.patch('/announcements/:id/confirm', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.announcement.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Announcement not found.' },
      });
    }

    const updated = await prisma.announcement.update({
      where: { id },
      data: {
        verification: request.user!.role === 'ADMIN' ? 'OFFICIAL' : 'MODERATOR_CONFIRMED',
        confirmedById: request.user!.id,
      },
    });

    return { ok: true, data: { announcement: updated } };
  });
}
