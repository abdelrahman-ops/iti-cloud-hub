import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { updateProfileSchema } from '@cloudhub/validation';
import { ACHIEVEMENT_DEFS } from '@cloudhub/shared';
import { requireAuth } from '../lib/auth.js';
import { serializeUser } from './auth.js';

export async function registerUserRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.patch('/users/me', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = updateProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid profile fields.', details: parsed.error.flatten() },
      });
    }

    if (parsed.data.nickname && parsed.data.nickname !== request.user!.nickname) {
      const taken = await prisma.user.findUnique({ where: { nickname: parsed.data.nickname } });
      if (taken) {
        return reply.status(409).send({
          ok: false,
          error: { code: 'NICKNAME_TAKEN', message: 'That nickname is already taken.' },
        });
      }
    }

    const updated = await prisma.user.update({
      where: { id: request.user!.id },
      data: {
        nickname: parsed.data.nickname ?? undefined,
        avatar: parsed.data.avatar ?? undefined,
        avatarUrl: parsed.data.avatarUrl === undefined ? undefined : parsed.data.avatarUrl,
        avatarAssetId: parsed.data.avatarAssetId === undefined ? undefined : parsed.data.avatarAssetId,
        title: parsed.data.title ?? undefined,
        favoriteTech: parsed.data.favoriteTech === undefined ? undefined : parsed.data.favoriteTech,
        bio: parsed.data.bio === undefined ? undefined : parsed.data.bio,
        isPublic: parsed.data.isPublic ?? undefined,
      },
    });

    return { ok: true, data: { user: serializeUser(updated) } };
  });

  app.get('/users/me/stats', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const userId = request.user!.id;

    const [progressCounts, bookmarksCount, postsCount, commentsCount, achievements, bookmarks] =
      await Promise.all([
        prisma.problemProgress.groupBy({
          by: ['status'],
          where: { userId },
          _count: { _all: true },
        }),
        prisma.bookmark.count({ where: { userId } }),
        prisma.communityPost.count({ where: { authorId: userId, isHidden: false } }),
        prisma.comment.count({ where: { authorId: userId, isHidden: false } }),
        prisma.userAchievement.findMany({ where: { userId }, orderBy: { unlockedAt: 'desc' } }),
        prisma.bookmark.findMany({
          where: { userId },
          include: { resource: true },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
      ]);

    const statusMap: Record<string, number> = {
      NOT_STARTED: 0,
      IN_PROGRESS: 0,
      SOLVED: 0,
      NEED_HELP: 0,
      REVIEWED: 0,
    };
    for (const row of progressCounts) {
      statusMap[row.status] = row._count._all;
    }

    return {
      ok: true,
      data: {
        progress: statusMap,
        bookmarksCount,
        contributionsCount: postsCount + commentsCount,
        postsCount,
        commentsCount,
        achievements: achievements.map((a) => ({
          code: a.code,
          unlockedAt: a.unlockedAt.toISOString(),
          ...(ACHIEVEMENT_DEFS[a.code] ?? { title: a.code, description: '', emoji: '🏅' }),
        })),
        savedResources: bookmarks.map((b) => b.resource),
      },
    };
  });

  app.get('/users/:nickname', async (request, reply) => {
    const { nickname } = request.params as { nickname: string };
    const user = await prisma.user.findUnique({ where: { nickname } });
    if (!user || !user.isPublic) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Public profile not found.' },
      });
    }

    const [solvedCount, postsCount, achievements] = await Promise.all([
      prisma.problemProgress.count({ where: { userId: user.id, status: { in: ['SOLVED', 'REVIEWED'] } } }),
      prisma.communityPost.count({ where: { authorId: user.id, isHidden: false } }),
      prisma.userAchievement.findMany({ where: { userId: user.id } }),
    ]);

    return {
      ok: true,
      data: {
        profile: {
          nickname: user.nickname,
          avatar: user.avatar,
          title: user.title,
          role: user.role,
          favoriteTech: user.favoriteTech,
          bio: user.bio,
          createdAt: user.createdAt.toISOString(),
          solvedCount,
          postsCount,
          achievements: achievements.map((a) => ({
            code: a.code,
            ...(ACHIEVEMENT_DEFS[a.code] ?? { title: a.code, description: '', emoji: '🏅' }),
          })),
        },
      },
    };
  });
}
