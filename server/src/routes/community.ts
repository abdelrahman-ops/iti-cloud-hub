import type { FastifyInstance } from 'fastify';
import type { PostCategory, PrismaClient } from '@prisma/client';
import { createCommentSchema, createPostSchema } from '@cloudhub/validation';
import { requireAuth, requireRole, unlockAchievement } from '../lib/auth.js';
import { NotificationService } from '../lib/notifications.js';

export async function registerCommunityRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/community/posts', async (request) => {
    const query = request.query as { category?: string; search?: string };
    const posts = await prisma.communityPost.findMany({
      where: {
        isHidden: false,
        category:
          query.category && query.category !== 'ALL'
            ? (query.category as PostCategory)
            : undefined,
        ...(query.search?.trim()
          ? {
              OR: [
                { title: { contains: query.search.trim(), mode: 'insensitive' } },
                { body: { contains: query.search.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
        _count: { select: { comments: { where: { isHidden: false } } } },
      },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    });

    return { ok: true, data: { posts } };
  });

  app.get('/community/posts/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const post = await prisma.communityPost.findFirst({
      where: { id, isHidden: false },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
        comments: {
          where: { isHidden: false },
          include: {
            author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!post) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Post not found.' },
      });
    }
    return { ok: true, data: { post } };
  });

  app.post('/community/posts', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createPostSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid post data.', details: parsed.error.flatten() },
      });
    }

    const post = await prisma.communityPost.create({
      data: {
        authorId: request.user!.id,
        category: parsed.data.category,
        title: parsed.data.title,
        body: parsed.data.body,
        tags: parsed.data.tags,
        codeSnippet: parsed.data.codeSnippet ?? null,
        externalUrl: parsed.data.externalUrl ?? null,
      },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
      },
    });

    await unlockAchievement(prisma, request.user!.id, 'COMMUNITY_VOICE');

    return reply.status(201).send({ ok: true, data: { post } });
  });

  app.post('/community/posts/:id/comments', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = createCommentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Comment cannot be empty.' },
      });
    }

    const post = await prisma.communityPost.findFirst({ where: { id, isHidden: false } });
    if (!post) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Post not found.' },
      });
    }

    const comment = await prisma.comment.create({
      data: {
        postId: id,
        authorId: request.user!.id,
        body: parsed.data.body,
      },
      include: {
        author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
      },
    });

    if (post.authorId !== request.user!.id) {
      const notifications = new NotificationService(prisma);
      await notifications.dispatch({
        userIds: [post.authorId],
        type: 'COMMUNITY_REPLY',
        title: `${request.user!.nickname} replied to your post`,
        body: parsed.data.body.slice(0, 120),
        link: `/community/${post.id}`,
        dedupeKeyPrefix: `community_reply:${comment.id}`,
      });
    }

    return reply.status(201).send({ ok: true, data: { comment } });
  });

  app.patch('/community/posts/:id/hide', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { id } = request.params as { id: string };
    const updated = await prisma.communityPost.update({
      where: { id },
      data: { isHidden: true },
    });
    return { ok: true, data: { post: updated } };
  });
}
