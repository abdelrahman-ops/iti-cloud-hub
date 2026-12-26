import type { FastifyInstance } from 'fastify';
import type { PrismaClient, Prisma } from '@prisma/client';
import { getGoogleAuthStatus, type AppEnv } from '../config/index.js';
import {
  createGoogleAuthClient,
  FIXTURE_DRIVE_FILES,
  FIXTURE_PROBLEMS_V1,
  FIXTURE_PROBLEMS_V2,
  FIXTURE_SCHEDULE_MALFORMED,
  FIXTURE_SCHEDULE_V1,
  FIXTURE_SCHEDULE_V2,
  LiveGoogleDriveReader,
  LiveGoogleSheetsReader,
  PublicCsvSheetsReader,
  PublicDriveFolderReader,
  SyncConflictError,
  SyncService,
} from '../sync/index.js';
import {
  assignCourseInstructorSchema,
  updateColumnMappingSchema,
  updateUserRoleSchema,
} from '@cloudhub/validation';
import { slugifyCourse } from '@cloudhub/shared';
import { requireRole } from '../lib/auth.js';

export async function registerIntegrationRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  const syncService = new SyncService(prisma);

  app.get('/integrations/status', async () => {
    const authStatus = getGoogleAuthStatus(env);
    const integrations = await prisma.externalIntegration.findMany({
      select: {
        id: true,
        key: true,
        type: true,
        name: true,
        sourceId: true,
        sheetName: true,
        isEnabled: true,
        lastSyncAt: true,
        lastSuccessAt: true,
        lastStatus: true,
        lastError: true,
        columnMapping: true,
      },
      orderBy: { key: 'asc' },
    });

    return {
      ok: true,
      data: {
        googleAuth: authStatus,
        allowFixtureSync: env.ALLOW_FIXTURE_SYNC,
        integrations: integrations.map((i) => ({
          ...i,
          hasSourceId: Boolean(i.sourceId && !i.sourceId.startsWith('PLACEHOLDER_')),
        })),
      },
    };
  });

  app.get('/integrations/runs', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const runs = await prisma.syncRun.findMany({
      include: {
        integration: { select: { key: true, name: true, type: true } },
        triggeredBy: { select: { id: true, nickname: true } },
        errors: true,
      },
      orderBy: { startedAt: 'desc' },
      take: 30,
    });
    return { ok: true, data: { runs } };
  });

  app.post('/integrations/sync/:key', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { key } = request.params as { key: string };
    const query = request.query as { mode?: string };

    const integration = await prisma.externalIntegration.findUnique({ where: { key } });
    if (!integration) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: `Integration "${key}" not found.` },
      });
    }

    const mode = query.mode ?? 'live';
    if (mode !== 'live') {
      if (!env.ALLOW_FIXTURE_SYNC || env.NODE_ENV === 'production') {
        return reply.status(403).send({
          ok: false,
          error: { code: 'FIXTURE_DISABLED', message: 'Fixture sync simulation is disabled.' },
        });
      }

      if (integration.type === 'GOOGLE_SHEETS_SCHEDULE') {
        const sheet =
          mode === 'fixture_v2'
            ? FIXTURE_SCHEDULE_V2
            : mode === 'fixture_malformed'
              ? FIXTURE_SCHEDULE_MALFORMED
              : FIXTURE_SCHEDULE_V1;
        const outcome = await syncService.syncSchedule({
          integrationKey: key,
          reader: { readSheet: async () => sheet },
          trigger: 'FIXTURE',
          triggeredByUserId: request.user!.id,
          notifyUsers: true,
        });
        return { ok: true, data: { outcome } };
      }

      if (integration.type === 'GOOGLE_SHEETS_PROBLEMS') {
        const sheet = mode === 'fixture_v2' ? FIXTURE_PROBLEMS_V2 : FIXTURE_PROBLEMS_V1;
        const outcome = await syncService.syncProblems({
          integrationKey: key,
          reader: { readSheet: async () => sheet },
          trigger: 'FIXTURE',
          triggeredByUserId: request.user!.id,
        });
        return { ok: true, data: { outcome } };
      }

      const outcome = await syncService.syncDrive({
        integrationKey: key,
        reader: { listFolderFiles: async () => FIXTURE_DRIVE_FILES },
        trigger: 'FIXTURE',
        triggeredByUserId: request.user!.id,
      });
      return { ok: true, data: { outcome } };
    }

    // Live Google sync (supports public_csv, api_key, service_account, oauth2)
    const authStatus = getGoogleAuthStatus(env);
    if (!authStatus.configured || !integration.sourceId || integration.sourceId.startsWith('PLACEHOLDER_')) {
      return reply.status(422).send({
        ok: false,
        error: {
          code: 'AWAITING_CREDENTIALS',
          message:
            authStatus.reason ??
            'Source Google Sheet/Drive ID is still a placeholder. Configure credentials and source IDs in .env or Admin Console.',
        },
      });
    }

    const sheetsReader =
      env.GOOGLE_AUTH_MODE === 'public_csv'
        ? new PublicCsvSheetsReader()
        : env.GOOGLE_AUTH_MODE === 'api_key'
          ? new LiveGoogleSheetsReader(env.GOOGLE_API_KEY)
          : new LiveGoogleSheetsReader(createGoogleAuthClient(env));

    const driveReader =
      env.GOOGLE_AUTH_MODE === 'public_csv' || env.GOOGLE_AUTH_MODE === 'api_key'
        ? new PublicDriveFolderReader()
        : new LiveGoogleDriveReader(createGoogleAuthClient(env));

    try {
      if (integration.type === 'GOOGLE_SHEETS_SCHEDULE') {
        const outcome = await syncService.syncSchedule({
          integrationKey: key,
          reader: sheetsReader,
          trigger: 'MANUAL',
          triggeredByUserId: request.user!.id,
          notifyUsers: true,
        });
        return { ok: true, data: { outcome } };
      }
      if (integration.type === 'GOOGLE_SHEETS_PROBLEMS') {
        const outcome = await syncService.syncProblems({
          integrationKey: key,
          reader: sheetsReader,
          trigger: 'MANUAL',
          triggeredByUserId: request.user!.id,
        });
        return { ok: true, data: { outcome } };
      }

      const outcome = await syncService.syncDrive({
        integrationKey: key,
        reader: driveReader,
        trigger: 'MANUAL',
        triggeredByUserId: request.user!.id,
      });
      return { ok: true, data: { outcome } };
    } catch (err) {
      if (err instanceof SyncConflictError) {
        return reply.status(409).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      throw err;
    }
  });

  app.patch('/integrations/:key/mapping', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const { key } = request.params as { key: string };
    const parsed = updateColumnMappingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid column mapping.', details: parsed.error.flatten() },
      });
    }

    const updated = await prisma.externalIntegration.update({
      where: { key },
      data: {
        sourceId: parsed.data.sourceId ?? undefined,
        sheetName: parsed.data.sheetName === undefined ? undefined : parsed.data.sheetName,
        isEnabled: parsed.data.isEnabled ?? undefined,
        columnMapping: parsed.data.columnMapping as Prisma.InputJsonValue,
      },
    });
    return { ok: true, data: { integration: updated } };
  });

  // Admin user role management
  app.get('/admin/users', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const users = await prisma.user.findMany({
      select: {
        id: true,
        nickname: true,
        avatar: true,
        title: true,
        role: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { ok: true, data: { users } };
  });

  app.patch('/admin/users/:id/role', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const { id } = request.params as { id: string };
    const parsed = updateUserRoleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid role.' },
      });
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        role: parsed.data.role,
        ...(parsed.data.rosterMemberId !== undefined
          ? { rosterMemberId: parsed.data.rosterMemberId || null }
          : {}),
      },
      select: { id: true, nickname: true, role: true, rosterMemberId: true },
    });
    return { ok: true, data: { user: updated } };
  });

  // Course Instructor Assignments (DB-backed course-scoped permissions)
  app.get('/admin/course-instructors', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'])) return;
    const assignments = await prisma.courseInstructorAssignment.findMany({
      include: {
        user: { select: { id: true, nickname: true, avatar: true, role: true } },
        assignedBy: { select: { id: true, nickname: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { ok: true, data: { assignments } };
  });

  app.post('/admin/course-instructors', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'])) return;
    const parsed = assignCourseInstructorSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid payload.' },
      });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
    if (!targetUser) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'User not found.' } });
    }

    const courseSlug = slugifyCourse(parsed.data.courseName);
    if (!courseSlug) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid course name.' } });
    }

    const assignment = await prisma.$transaction(async (tx) => {
      if (targetUser.role === 'MEMBER' || targetUser.role === 'VISITOR') {
        await tx.user.update({
          where: { id: targetUser.id },
          data: { role: 'COURSE_INSTRUCTOR' },
        });
      }
      return tx.courseInstructorAssignment.upsert({
        where: { userId_courseSlug: { userId: targetUser.id, courseSlug } },
        update: { courseName: parsed.data.courseName, assignedById: request.user!.id },
        create: {
          userId: targetUser.id,
          courseSlug,
          courseName: parsed.data.courseName,
          assignedById: request.user!.id,
        },
        include: {
          user: { select: { id: true, nickname: true, avatar: true, role: true } },
        },
      });
    });

    return reply.status(201).send({ ok: true, data: { assignment } });
  });

  app.delete('/admin/course-instructors/:id', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'])) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.courseInstructorAssignment.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } });
    }
    await prisma.courseInstructorAssignment.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });
}
