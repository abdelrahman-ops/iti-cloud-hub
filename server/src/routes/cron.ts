import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { AppEnv } from '../config/index.js';
import { safeCompare } from '../lib/auth.js';
import { NotificationService } from '../lib/notifications.js';
import { buildSheetsReader, SyncService } from '../sync/index.js';

function isAuthorizedCronOrAdmin(
  request: FastifyRequest,
  reply: FastifyReply,
  env: AppEnv,
): boolean {
  if (request.user && (request.user.role === 'ADMIN' || request.user.role === 'SUPERVISOR')) {
    return true;
  }
  const authHeader = request.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = (request.headers['x-cron-secret'] as string | undefined)?.trim() || bearer;
  if (env.CRON_SECRET && headerSecret && safeCompare(headerSecret, env.CRON_SECRET)) {
    return true;
  }
  reply.status(401).send({
    ok: false,
    error: { code: 'UNAUTHORIZED', message: 'Valid CRON_SECRET or Admin session required.' },
  });
  return false;
}

export async function registerCronRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  const notifications = new NotificationService(prisma);
  const syncService = new SyncService(prisma);

  const handlePushCron = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorizedCronOrAdmin(request, reply, env)) return;
    const result = await notifications.processPendingDeliveries({ limit: 50 });
    return { ok: true, data: { result } };
  };

  const handleWeeklySyncCron = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorizedCronOrAdmin(request, reply, env)) return;
    const reader = buildSheetsReader(env);
    if (!reader) {
      return reply.status(503).send({
        ok: false,
        error: { code: 'GOOGLE_AUTH_MISSING', message: 'Google Sheets reader is not configured.' },
      });
    }
    const problems = await syncService.syncProblems({
      integrationKey: 'problems-main',
      reader,
      trigger: 'SCHEDULED',
      reconciliationMode: 'WEEKLY_SATURDAY',
    });
    const schedule = await syncService.syncSchedule({
      integrationKey: 'schedule-main',
      reader,
      trigger: 'SCHEDULED',
    });
    return { ok: true, data: { problems, schedule } };
  };

  app.get('/cron/push-deliveries', handlePushCron);
  app.post('/cron/push-deliveries', handlePushCron);
  app.get('/cron/weekly-sync', handleWeeklySyncCron);
  app.post('/cron/weekly-sync', handleWeeklySyncCron);
}
