import type { FastifyInstance } from 'fastify';
import type { PrismaClient, Prisma } from '@prisma/client';
import { createResourceSchema } from '@cloudhub/validation';
import { requireAuth, requireRole, unlockAchievement } from '../lib/auth.js';

export async function registerResourceRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/resources', async (request) => {
    const query = request.query as {
      search?: string;
      subject?: string;
      category?: string;
      bookmarked?: string;
    };

    const where: Prisma.ResourceWhereInput = { isMissing: false };
    if (query.subject && query.subject !== 'ALL') {
      where.subject = { equals: query.subject, mode: 'insensitive' };
    }
    if (query.category && query.category !== 'ALL') {
      where.fileCategory = { equals: query.category, mode: 'insensitive' };
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { description: { contains: s, mode: 'insensitive' } },
        { subject: { contains: s, mode: 'insensitive' } },
        { contributor: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [resources, subjectsRaw] = await Promise.all([
      prisma.resource.findMany({
        where,
        include: {
          bookmarks: request.user ? { where: { userId: request.user.id }, take: 1 } : false,
        },
        orderBy: [{ driveModifiedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.resource.findMany({
        where: { isMissing: false },
        select: { subject: true },
        distinct: ['subject'],
      }),
    ]);

    const mapped = resources
      .map((r) => {
        const isBookmarked =
          Boolean(request.user && Array.isArray(r.bookmarks) && r.bookmarks.length > 0);
        return {
          id: r.id,
          sourceType: r.sourceType,
          driveFileId: r.driveFileId,
          title: r.title,
          description: r.description,
          mimeType: r.mimeType,
          fileCategory: r.fileCategory,
          subject: r.subject,
          folderPath: r.folderPath,
          contributor: r.contributor,
          webViewLink: r.webViewLink,
          embedUrl: r.embedUrl,
          embedStatus: r.embedStatus,
          embedHint: r.embedHint,
          driveModifiedAt: r.driveModifiedAt?.toISOString() ?? null,
          sizeBytes: r.sizeBytes,
          isBrokenReported: r.isBrokenReported,
          lastSyncedAt: r.lastSyncedAt?.toISOString() ?? null,
          isBookmarked,
        };
      })
      .filter((r) => (query.bookmarked === 'true' ? r.isBookmarked : true));

    return {
      ok: true,
      data: {
        resources: mapped,
        subjects: subjectsRaw.map((s) => s.subject).filter(Boolean),
      },
    };
  });

  app.get('/resources/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const r = await prisma.resource.findUnique({
      where: { id },
      include: {
        bookmarks: request.user ? { where: { userId: request.user.id }, take: 1 } : false,
      },
    });
    if (!r) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Resource not found.' },
      });
    }
    return {
      ok: true,
      data: {
        resource: {
          ...r,
          isBookmarked: Boolean(request.user && Array.isArray(r.bookmarks) && r.bookmarks.length > 0),
        },
      },
    };
  });

  app.post('/resources', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = createResourceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid resource payload.', details: parsed.error.flatten() },
      });
    }

    const created = await prisma.resource.create({
      data: {
        sourceType: 'EXTERNAL_LINK',
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        subject: parsed.data.subject,
        fileCategory: parsed.data.fileCategory,
        webViewLink: parsed.data.webViewLink,
        folderPath: parsed.data.folderPath ?? null,
        contributor: parsed.data.contributor ?? request.user!.nickname,
        embedStatus: 'UNSUPPORTED',
        embedHint: 'External technical resource. Open in a new tab to read.',
      },
    });

    return reply.status(201).send({ ok: true, data: { resource: created } });
  });

  app.post('/resources/:id/report-broken', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const resource = await prisma.resource.findUnique({ where: { id } });
    if (!resource) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Resource not found.' },
      });
    }

    await prisma.$transaction([
      prisma.resource.update({ where: { id }, data: { isBrokenReported: true } }),
      prisma.report.create({
        data: {
          reporterId: request.user!.id,
          targetType: 'RESOURCE',
          targetId: id,
          reason: 'Broken or inaccessible resource link',
        },
      }),
    ]);

    return { ok: true, data: { reported: true } };
  });

  // Bookmarks
  app.get('/bookmarks', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const bookmarks = await prisma.bookmark.findMany({
      where: { userId: request.user!.id },
      include: { resource: true },
      orderBy: { createdAt: 'desc' },
    });
    return { ok: true, data: { bookmarks } };
  });

  app.post('/bookmarks/:resourceId', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { resourceId } = request.params as { resourceId: string };
    const resource = await prisma.resource.findUnique({ where: { id: resourceId } });
    if (!resource) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Resource not found.' },
      });
    }

    await prisma.bookmark.upsert({
      where: { userId_resourceId: { userId: request.user!.id, resourceId } },
      update: {},
      create: { userId: request.user!.id, resourceId },
    });
    await unlockAchievement(prisma, request.user!.id, 'BOOKMARK_CURATOR');

    return reply.status(201).send({ ok: true, data: { bookmarked: true } });
  });

  app.delete('/bookmarks/:resourceId', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { resourceId } = request.params as { resourceId: string };
    await prisma.bookmark.deleteMany({
      where: { userId: request.user!.id, resourceId },
    });
    return { ok: true, data: { bookmarked: false } };
  });
}
