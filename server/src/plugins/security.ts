import type { FastifyInstance } from 'fastify';
import type { PrismaClient, User } from '@prisma/client';
import type { AppEnv } from '../config/index.js';
import { hashToken } from '../lib/auth.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    sessionId: string | null;
  }
}

export async function registerSecurityHooks(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  // Resolve authenticated session from HttpOnly cookie ONLY (never trust client-supplied userId)
  app.addHook('onRequest', async (request) => {
    const rawCookie = request.cookies?.[env.SESSION_COOKIE_NAME];
    if (!rawCookie || typeof rawCookie !== 'string' || rawCookie.length < 16) {
      request.user = null;
      request.sessionId = null;
      return;
    }

    const tokenHash = hashToken(rawCookie);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session || session.expiresAt.getTime() < Date.now()) {
      request.user = null;
      request.sessionId = null;
      return;
    }

    request.user = session.user;
    request.sessionId = session.id;

    // Best-effort lastSeenAt update without blocking request
    if (Date.now() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
      prisma.session
        .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
        .catch(() => {});
    }
  });

  // CSRF Origin / Referer guard on mutating requests when Origin header is present
  app.addHook('onRequest', async (request, reply) => {
    const method = request.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

    const origin = request.headers.origin;
    if (!origin) return; // Non-browser / same-origin proxy / inject calls

    const allowed = env.CORS_ORIGINS;
    if (!allowed.includes(origin)) {
      return reply.status(403).send({
        ok: false,
        error: {
          code: 'CSRF_ORIGIN_REJECTED',
          message: 'Request origin is not in the allowed CORS/CSRF origin list.',
        },
      });
    }
  });
}
