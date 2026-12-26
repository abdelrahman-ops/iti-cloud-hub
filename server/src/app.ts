import type { IncomingMessage, ServerResponse } from 'node:http';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from './config/index.js';
import { registerSecurityHooks } from './plugins/security.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerUserRoutes } from './routes/users.js';
import { registerHomeRoutes } from './routes/home.js';
import { registerScheduleRoutes } from './routes/schedule.js';
import { registerProblemRoutes } from './routes/problems.js';
import { registerResourceRoutes } from './routes/resources.js';
import { registerExamRoutes } from './routes/exams.js';
import { registerAnnouncementRoutes } from './routes/announcements.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { registerBusRoutes } from './routes/bus.js';
import { registerCommunityRoutes } from './routes/community.js';
import { registerCommandRoutes } from './routes/commands.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerRotationRoutes } from './routes/rotation.js';
import { registerPlanningRoutes } from './routes/planning.js';
import { registerTaskRoutes } from './routes/tasks.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerStorageRoutes } from './routes/storage.js';
import { registerPublicShareRoutes } from './routes/publicShare.js';
import { registerArenaRoutes } from './routes/arena.js';
import { registerCronRoutes } from './routes/cron.js';
import { registerAdminPushTestRoutes } from './routes/adminPushTest.js';

export async function buildApp(options: { prisma: PrismaClient; env: AppEnv }) {
  const { prisma, env } = options;

  const app = Fastify({
    bodyLimit: 22 * 1024 * 1024, // 22 MB to support base64-encoded 15 MB task file uploads
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: [
              'req.headers.cookie',
              'req.headers.authorization',
              'req.body.recoveryCode',
              'req.body.secret',
            ],
          },
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cookie, {
    secret: env.SESSION_SECRET,
  });

  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(rateLimit, {
    max: env.NODE_ENV === 'test' ? 2000 : 180,
    timeWindow: '1 minute',
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'CloudHub API',
        description: 'REST API for the ITI Cloud Platform Development community & Google sync platform',
        version: '1.0.0',
      },
      servers: [{ url: '/api/v1' }],
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  await registerSecurityHooks(app, prisma, env);

  app.setErrorHandler((error, _request, reply) => {
    const statusCode =
      typeof (error as { statusCode?: number }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    const errMsg = error instanceof Error ? error.message : 'Internal server error';
    const message =
      statusCode >= 500 && env.NODE_ENV === 'production'
        ? 'Internal server error'
        : errMsg;
    reply.status(statusCode).send({
      ok: false,
      error: {
        code: statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
        message,
      },
    });
  });

  await app.register(
    async (v1) => {
      v1.get('/health', async () => {
        await prisma.$queryRaw`SELECT 1`;
        const integrations = await prisma.externalIntegration.findMany({
          select: { key: true, lastStatus: true, lastSuccessAt: true },
        });
        return {
          ok: true,
          data: {
            status: 'healthy',
            timestamp: new Date().toISOString(),
            integrations,
          },
        };
      });

      await registerAuthRoutes(v1, prisma, env);
      await registerUserRoutes(v1, prisma);
      await registerHomeRoutes(v1, prisma);
      await registerScheduleRoutes(v1, prisma, env);
      await registerProblemRoutes(v1, prisma);
      await registerResourceRoutes(v1, prisma);
      await registerExamRoutes(v1, prisma);
      await registerAnnouncementRoutes(v1, prisma);
      await registerNotificationRoutes(v1, prisma);
      await registerBusRoutes(v1, prisma);
      await registerCommunityRoutes(v1, prisma);
      await registerCommandRoutes(v1, prisma);
      await registerReportRoutes(v1, prisma);
      await registerIntegrationRoutes(v1, prisma, env);
      await registerRotationRoutes(v1, prisma, env);
      await registerPlanningRoutes(v1, prisma);
      await registerTaskRoutes(v1, prisma);
      await registerProjectRoutes(v1, prisma);
      await registerStorageRoutes(v1, prisma, env);
      await registerPublicShareRoutes(v1, prisma);
      await registerArenaRoutes(v1, prisma, env);
      await registerCronRoutes(v1, prisma, env);
      await registerAdminPushTestRoutes(v1, prisma, env);
    },
    { prefix: '/api/v1' },
  );

  return app;
}

let cachedAppPromise: Promise<Awaited<ReturnType<typeof buildApp>>> | null = null;

async function getServerlessApp() {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      const { getEnv } = await import('./config/index.js');
      const { prisma } = await import('./lib/prisma.js');
      const app = await buildApp({ prisma, env: getEnv() });
      await app.ready();
      return app;
    })();
  }
  return cachedAppPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getServerlessApp();
  app.server.emit('request', req, res);
}
