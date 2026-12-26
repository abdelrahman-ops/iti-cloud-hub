import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from '../config/index.js';
import {
  createPersonaSchema,
  elevateAdminSchema,
  recoverPersonaSchema,
} from '@cloudhub/validation';
import {
  clearSessionCookie,
  createUserSession,
  generateRecoveryCode,
  hashToken,
  requireAuth,
  safeCompare,
  setSessionCookie,
  unlockAchievement,
} from '../lib/auth.js';

export function serializeUser(user: {
  id: string;
  nickname: string;
  avatar: string;
  avatarUrl?: string | null;
  title: string;
  role: string;
  favoriteTech: string | null;
  bio: string | null;
  isPublic: boolean;
  rosterMemberId?: string | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatar: user.avatar,
    avatarUrl: user.avatarUrl ?? null,
    title: user.title,
    role: user.role,
    favoriteTech: user.favoriteTech,
    bio: user.bio,
    isPublic: user.isPublic,
    rosterMemberId: user.rosterMemberId ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  app.get('/auth/me', async (request) => {
    if (!request.user) {
      return { ok: true, data: { user: null } };
    }
    const unreadNotifications = await prisma.notification.count({
      where: { userId: request.user.id, isRead: false },
    });
    return {
      ok: true,
      data: {
        user: serializeUser(request.user),
        unreadNotifications,
      },
    };
  });

  app.post('/auth/persona', async (request, reply) => {
    const parsed = createPersonaSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid persona details.', details: parsed.error.flatten() },
      });
    }

    const existing = await prisma.user.findUnique({
      where: { nickname: parsed.data.nickname },
    });
    if (existing) {
      return reply.status(409).send({
        ok: false,
        error: { code: 'NICKNAME_TAKEN', message: 'That nickname is already claimed by another cohort member.' },
      });
    }

    const recoveryCode = generateRecoveryCode();
    const recoveryCodeHash = hashToken(recoveryCode);

    const user = await prisma.user.create({
      data: {
        nickname: parsed.data.nickname,
        avatar: parsed.data.avatar,
        title: parsed.data.title,
        favoriteTech: parsed.data.favoriteTech ?? null,
        bio: parsed.data.bio ?? null,
        isPublic: parsed.data.isPublic,
        role: 'MEMBER',
        recoveryCodeHash,
        notificationPref: { create: {} },
      },
    });

    await unlockAchievement(prisma, user.id, 'FIRST_PERSONA');

    const { rawToken, expiresAt } = await createUserSession(
      prisma,
      user.id,
      env,
      request.headers['user-agent'],
    );
    setSessionCookie(reply, rawToken, expiresAt, env);

    return reply.status(201).send({
      ok: true,
      data: {
        user: serializeUser(user),
        recoveryCode,
        persistenceNotice:
          'Your persona is stored in an HttpOnly session cookie. Save your recovery code to restore it on another device or if browser data is cleared.',
      },
    });
  });

  app.post('/auth/recover', async (request, reply) => {
    const parsed = recoverPersonaSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide both nickname and recovery code.' },
      });
    }

    const user = await prisma.user.findUnique({
      where: { nickname: parsed.data.nickname },
    });
    if (!user || !user.recoveryCodeHash || !safeCompare(user.recoveryCodeHash, hashToken(parsed.data.recoveryCode.trim()))) {
      return reply.status(401).send({
        ok: false,
        error: { code: 'INVALID_RECOVERY', message: 'Invalid nickname or recovery code.' },
      });
    }

    const { rawToken, expiresAt } = await createUserSession(
      prisma,
      user.id,
      env,
      request.headers['user-agent'],
    );
    setSessionCookie(reply, rawToken, expiresAt, env);

    return {
      ok: true,
      data: { user: serializeUser(user) },
    };
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.sessionId) {
      await prisma.session.delete({ where: { id: request.sessionId } }).catch(() => {});
    }
    clearSessionCookie(reply, env);
    return { ok: true, data: { loggedOut: true } };
  });

  app.post('/auth/elevate', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    if (!env.ADMIN_BOOTSTRAP_SECRET) {
      return reply.status(403).send({
        ok: false,
        error: { code: 'BOOTSTRAP_DISABLED', message: 'Admin bootstrap is disabled in this environment.' },
      });
    }
    const body = request.body as {
      secret?: string;
      role?: 'ADMIN' | 'SUPERVISOR' | 'TRACK_LEADER' | 'MODERATOR';
      rosterMemberId?: string | null;
    };
    const parsed = elevateAdminSchema.safeParse({ secret: body?.secret });
    if (!parsed.success || !safeCompare(parsed.data.secret, env.ADMIN_BOOTSTRAP_SECRET)) {
      return reply.status(403).send({
        ok: false,
        error: { code: 'INVALID_SECRET', message: 'Invalid bootstrap secret.' },
      });
    }

    const targetRole =
      body?.role && ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'MODERATOR'].includes(body.role)
        ? body.role
        : 'ADMIN';

    const updated = await prisma.user.update({
      where: { id: request.user!.id },
      data: {
        role: targetRole,
        ...(body?.rosterMemberId !== undefined ? { rosterMemberId: body.rosterMemberId || null } : {}),
      },
    });

    return { ok: true, data: { user: serializeUser(updated) } };
  });
}
