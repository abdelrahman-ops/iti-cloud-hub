import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import {
  cohortImportSchema,
  cohortMemberCreateSchema,
  cohortMemberUpdateSchema,
  generateRotationSchema,
  reassignSlotSchema,
  rotationAbsenceSchema,
  rotationSettingsSchema,
  trainingDayOverrideSchema,
  updateSlotProgressSchema,
  videoReviewSchema,
  videoSubmissionSchema,
} from '@cloudhub/validation';
import { parseYouTubeUrl } from '@cloudhub/shared';
import { getGoogleAuthStatus, type AppEnv } from '../config/index.js';
import { planFairRotation } from '../sync/rotationEngine.js';
import { buildSheetsReader, SyncConflictError, SyncService } from '../sync/index.js';
import { requireAuth, requireProblemSyncAuth, requireRole } from '../lib/auth.js';

function getTodayIso(timezone = 'Africa/Cairo'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timezone,
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

async function logAudit(
  prisma: PrismaClient,
  actor: { id: string; nickname: string } | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown>,
) {
  await prisma.auditLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorName: actor?.nickname ?? 'system',
      action,
      entityType,
      entityId,
      details: details as object,
    },
  });
}

const assignmentInclude = {
  slots: {
    include: {
      member: true,
      solves: {
        select: {
          memberId: true,
          solved: true,
          submissionUrl: true,
          verificationStatus: true,
          solvedAt: true,
          markedByUserId: true,
        },
      },
    },
    orderBy: { slotIndex: 'asc' as const },
  },
  videoSubmissions: {
    orderBy: { submittedAt: 'desc' as const },
  },
};

export async function registerRotationRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: AppEnv,
) {
  const syncService = new SyncService(prisma);

  // Public-friendly Today & overview endpoint
  app.get('/rotation/today', async () => {
    const settings = await prisma.rotationSettings.upsert({
      where: { id: 'default' },
      update: {},
      create: { id: 'default', activeWeekdays: [0, 1, 2, 3, 4], studentsPerDay: 2 },
    });
    const today = getTodayIso(settings.timezone);

    const [
      todayAssignment,
      upcoming,
      recent,
      totalCompleted,
      totalVideos,
      pendingReviews,
      memberCount,
      integration,
      latestRun,
    ] = await Promise.all([
      prisma.dailyAssignment.findUnique({
        where: { date: today },
        include: assignmentInclude,
      }),
      prisma.dailyAssignment.findMany({
        where: { date: { gt: today } },
        include: assignmentInclude,
        orderBy: { date: 'asc' },
        take: 5,
      }),
      prisma.dailyAssignment.findMany({
        where: { date: { lt: today } },
        include: assignmentInclude,
        orderBy: { date: 'desc' },
        take: 14,
      }),
      prisma.dailyAssignment.count({ where: { status: 'COMPLETED' } }),
      prisma.videoSubmission.count({ where: { youtubeUrl: { not: null } } }),
      prisma.videoSubmission.count({
        where: { reviewStatus: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      }),
      prisma.cohortMember.count({ where: { isActive: true, leadershipRole: { not: 'SUPERVISOR' } } }),
      prisma.externalIntegration.findUnique({
        where: { key: 'problems-main' },
        select: {
          key: true,
          name: true,
          sourceId: true,
          sheetName: true,
          lastSyncAt: true,
          lastSuccessAt: true,
          lastStatus: true,
          lastError: true,
        },
      }),
      prisma.syncRun.findFirst({
        where: { integration: { key: 'problems-main' } },
        orderBy: { startedAt: 'desc' },
        include: { triggeredBy: { select: { id: true, nickname: true, role: true } } },
      }),
    ]);

    return {
      ok: true,
      data: {
        today,
        settings,
        todayAssignment,
        upcoming,
        recent,
        integration,
        latestRun,
        summary: {
          activeMembers: memberCount,
          totalCompleted,
          totalVideos,
          pendingReviews,
        },
      },
    };
  });

  // Authorized Manual Problem-Solving Schedule Sync (Admin, Track Leader, Supervisor Ahmed Maher, Leader Mahmoud)
  app.post('/rotation/sync', async (request, reply) => {
    if (!(await requireProblemSyncAuth(request, reply, prisma))) return;

    const integration = await prisma.externalIntegration.findUnique({
      where: { key: 'problems-main' },
    });
    if (!integration) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem-solving integration is not configured.' },
      });
    }

    const authStatus = getGoogleAuthStatus(env);
    if (!authStatus.configured || !integration.sourceId || integration.sourceId.startsWith('PLACEHOLDER_')) {
      return reply.status(422).send({
        ok: false,
        error: {
          code: 'AWAITING_CREDENTIALS',
          message: 'Google Sheets connection is not configured yet.',
        },
      });
    }

    try {
      const outcome = await syncService.syncProblems({
        integrationKey: 'problems-main',
        reader: buildSheetsReader(env),
        trigger: 'MANUAL',
        triggeredByUserId: request.user!.id,
        reconciliationMode: 'MANUAL',
        notifyUsers: true,
      });

      await logAudit(prisma, request.user, 'PROBLEMS_MANUAL_SYNC', 'ExternalIntegration', integration.id, {
        status: outcome.status,
        itemsProcessed: outcome.itemsProcessed,
        itemsAdded: outcome.itemsAdded,
      });

      if (outcome.status === 'FAILED') {
        return reply.status(502).send({
          ok: false,
          error: {
            code: 'SYNC_FAILED',
            message: 'Could not synchronize the problem-solving sheet. Previous assignments and completions were preserved.',
          },
        });
      }

      return { ok: true, data: { outcome } };
    } catch (err) {
      if (err instanceof SyncConflictError) {
        return reply.status(409).send({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      return reply.status(502).send({
        ok: false,
        error: {
          code: 'SYNC_FAILED',
          message: 'Problem-solving sheet sync failed. Existing assignments and completion history remain intact.',
        },
      });
    }
  });

  // Honest LeetCode & Slot Completion Tracking (distinguishes SELF_REPORTED vs EVIDENCE_LINKED)
  app.patch('/rotation/slots/:slotId/progress', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { slotId } = request.params as { slotId: string };
    const parsed = updateSlotProgressSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid progress update.' },
      });
    }

    const slot = await prisma.assignmentSlot.findUnique({ where: { id: slotId } });
    if (!slot) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Assignment slot not found.' },
      });
    }

    const isPrivileged = ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'MODERATOR'].includes(request.user!.role);
    const targetMemberId =
      parsed.data.memberId && isPrivileged
        ? parsed.data.memberId
        : request.user!.rosterMemberId ?? slot.memberId;

    if (parsed.data.slotStatus || parsed.data.problemUrl !== undefined) {
      await prisma.assignmentSlot.update({
        where: { id: slotId },
        data: {
          ...(parsed.data.slotStatus ? { slotStatus: parsed.data.slotStatus } : {}),
          ...(parsed.data.problemUrl !== undefined ? { problemUrl: parsed.data.problemUrl } : {}),
        },
      });
    }

    const isSolved =
      parsed.data.solved !== undefined
        ? parsed.data.solved
        : parsed.data.slotStatus === 'SOLVED';

    const verificationStatus = parsed.data.submissionUrl ? 'EVIDENCE_LINKED' : 'SELF_REPORTED';

    const solve = await prisma.cohortSolve.upsert({
      where: { slotId_memberId: { slotId, memberId: targetMemberId } },
      update: {
        solved: isSolved,
        submissionUrl:
          parsed.data.submissionUrl === undefined ? undefined : parsed.data.submissionUrl,
        verificationStatus: isSolved ? verificationStatus : 'SELF_REPORTED',
        markedByUserId: request.user!.id,
        solvedAt: isSolved ? new Date() : null,
      },
      create: {
        slotId,
        memberId: targetMemberId,
        solved: isSolved,
        submissionUrl: parsed.data.submissionUrl ?? null,
        verificationStatus: isSolved ? verificationStatus : 'SELF_REPORTED',
        markedByUserId: request.user!.id,
        solvedAt: isSolved ? new Date() : null,
      },
    });

    if (slot.problemId) {
      await prisma.problemProgress.upsert({
        where: { problemId_userId: { problemId: slot.problemId, userId: request.user!.id } },
        update: {
          status: isSolved ? 'SOLVED' : parsed.data.slotStatus === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'NOT_STARTED',
          solutionUrl: parsed.data.submissionUrl ?? undefined,
          leetcodeUrl: parsed.data.problemUrl ?? slot.problemUrl ?? undefined,
          verificationStatus: isSolved ? verificationStatus : 'SELF_REPORTED',
          solvedAt: isSolved ? new Date() : null,
        },
        create: {
          problemId: slot.problemId,
          userId: request.user!.id,
          status: isSolved ? 'SOLVED' : 'IN_PROGRESS',
          solutionUrl: parsed.data.submissionUrl ?? null,
          leetcodeUrl: parsed.data.problemUrl ?? slot.problemUrl ?? null,
          verificationStatus: isSolved ? verificationStatus : 'SELF_REPORTED',
          solvedAt: isSolved ? new Date() : null,
        },
      });
    }

    return { ok: true, data: { solve } };
  });

  app.get('/rotation/assignments', async (request) => {
    const query = request.query as { scope?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '30', 10) || 30));
    const settings = await prisma.rotationSettings.findUnique({ where: { id: 'default' } });
    const today = getTodayIso(settings?.timezone ?? 'Africa/Cairo');

    const where =
      query.scope === 'upcoming'
        ? { date: { gte: today } }
        : query.scope === 'past'
          ? { date: { lt: today } }
          : {};

    const assignments = await prisma.dailyAssignment.findMany({
      where,
      include: assignmentInclude,
      orderBy: { date: query.scope === 'upcoming' ? 'asc' : 'desc' },
      take: limit,
    });

    return { ok: true, data: { assignments, today } };
  });

  app.get('/rotation/assignments/:date', async (request, reply) => {
    const { date } = request.params as { date: string };
    const assignment = await prisma.dailyAssignment.findUnique({
      where: { date },
      include: assignmentInclude,
    });
    if (!assignment) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'No rotation assignment found for that date.' },
      });
    }
    return { ok: true, data: { assignment } };
  });

  // Fairness & cohort statistics (no toxic leaderboard!)
  app.get('/rotation/stats', async () => {
    const [members, slots, videos, completedSessions, missedSessions] = await Promise.all([
      prisma.cohortMember.findMany({
        orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { displayName: 'asc' }],
      }),
      prisma.assignmentSlot.findMany({
        include: { assignment: { select: { date: true, status: true } } },
      }),
      prisma.videoSubmission.findMany({
        select: { reviewStatus: true, slotId: true },
      }),
      prisma.dailyAssignment.count({ where: { status: 'COMPLETED' } }),
      prisma.dailyAssignment.count({ where: { status: 'MISSED' } }),
    ]);

    const turnsByMember = new Map<string, number>();
    const lastDateByMember = new Map<string, string>();
    const videosBySlot = new Set(videos.map((v) => v.slotId).filter(Boolean));
    const videoCountByMember = new Map<string, number>();

    for (const s of slots) {
      turnsByMember.set(s.memberId, (turnsByMember.get(s.memberId) ?? 0) + 1);
      const prev = lastDateByMember.get(s.memberId);
      if (!prev || s.assignment.date > prev) {
        lastDateByMember.set(s.memberId, s.assignment.date);
      }
      if (videosBySlot.has(s.id)) {
        videoCountByMember.set(s.memberId, (videoCountByMember.get(s.memberId) ?? 0) + 1);
      }
    }

    const distribution = members.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      avatar: m.avatar,
      isActive: m.isActive,
      turns: turnsByMember.get(m.id) ?? 0,
      videos: videoCountByMember.get(m.id) ?? 0,
      lastDate: lastDateByMember.get(m.id) ?? null,
    }));

    const activeTurns = distribution.filter((d) => d.isActive).map((d) => d.turns);
    const minTurns = activeTurns.length ? Math.min(...activeTurns) : 0;
    const maxTurns = activeTurns.length ? Math.max(...activeTurns) : 0;

    return {
      ok: true,
      data: {
        completedSessions,
        missedSessions,
        videosSubmitted: videos.length,
        videosApproved: videos.filter((v) => v.reviewStatus === 'APPROVED').length,
        videosAwaitingReview: videos.filter(
          (v) => v.reviewStatus === 'SUBMITTED' || v.reviewStatus === 'UNDER_REVIEW',
        ).length,
        fairnessSpread: maxTurns - minTurns,
        activeMembersWithTurn: distribution.filter((d) => d.isActive && d.turns > 0).length,
        activeMembersTotal: distribution.filter((d) => d.isActive).length,
        distribution,
      },
    };
  });

  // Roster Management
  app.get('/rotation/roster', async () => {
    const members = await prisma.cohortMember.findMany({
      orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { displayName: 'asc' }],
    });
    return { ok: true, data: { members } };
  });

  app.post('/rotation/roster', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = cohortMemberCreateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid member data.', details: parsed.error.flatten() },
      });
    }
    const member = await prisma.cohortMember.create({ data: parsed.data });
    await logAudit(prisma, request.user, 'ROSTER_CREATE', 'CohortMember', member.id, { displayName: member.displayName });
    return reply.status(201).send({ ok: true, data: { member } });
  });

  app.post('/rotation/roster/import', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const parsed = cohortImportSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid roster import payload.', details: parsed.error.flatten() },
      });
    }
    const imported = [];
    for (let i = 0; i < parsed.data.members.length; i += 1) {
      const m = parsed.data.members[i];
      const rec = await prisma.cohortMember.upsert({
        where: { displayName: m.displayName },
        update: {
          nickname: m.nickname ?? undefined,
          avatar: m.avatar,
          isActive: m.isActive,
          githubUrl: m.githubUrl ?? undefined,
          youtubeChannelUrl: m.youtubeChannelUrl ?? undefined,
          sortOrder: m.sortOrder ?? i,
        },
        create: {
          displayName: m.displayName,
          nickname: m.nickname ?? null,
          avatar: m.avatar,
          isActive: m.isActive,
          githubUrl: m.githubUrl ?? null,
          youtubeChannelUrl: m.youtubeChannelUrl ?? null,
          sortOrder: m.sortOrder ?? i,
        },
      });
      imported.push(rec);
    }
    await logAudit(prisma, request.user, 'ROSTER_IMPORT', 'CohortMember', null, { count: imported.length });
    return reply.status(201).send({ ok: true, data: { count: imported.length, members: imported } });
  });

  app.patch('/rotation/roster/:id', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { id } = request.params as { id: string };
    const parsed = cohortMemberUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid member update.', details: parsed.error.flatten() },
      });
    }
    const updated = await prisma.cohortMember.update({ where: { id }, data: parsed.data });
    await logAudit(prisma, request.user, 'ROSTER_UPDATE', 'CohortMember', id, parsed.data as Record<string, unknown>);
    return { ok: true, data: { member: updated } };
  });

  // Rotation Settings, Calendar Overrides & Absences
  app.get('/rotation/settings', async () => {
    const [settings, overrides, absences] = await Promise.all([
      prisma.rotationSettings.upsert({
        where: { id: 'default' },
        update: {},
        create: { id: 'default', activeWeekdays: [0, 1, 2, 3, 4], studentsPerDay: 2 },
      }),
      prisma.trainingDayOverride.findMany({ orderBy: { date: 'desc' }, take: 60 }),
      prisma.rotationAbsence.findMany({
        include: { member: { select: { id: true, displayName: true, avatar: true } } },
        orderBy: { startDate: 'desc' },
        take: 60,
      }),
    ]);
    return { ok: true, data: { settings, overrides, absences } };
  });

  app.patch('/rotation/settings', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN'])) return;
    const parsed = rotationSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid rotation settings.', details: parsed.error.flatten() },
      });
    }
    const settings = await prisma.rotationSettings.upsert({
      where: { id: 'default' },
      update: parsed.data,
      create: { id: 'default', ...parsed.data },
    });
    await logAudit(prisma, request.user, 'ROTATION_SETTINGS_UPDATE', 'RotationSettings', 'default', parsed.data as Record<string, unknown>);
    return { ok: true, data: { settings } };
  });

  app.post('/rotation/overrides', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = trainingDayOverrideSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid day override.' },
      });
    }
    const override = await prisma.trainingDayOverride.upsert({
      where: { date: parsed.data.date },
      update: { isTrainingDay: parsed.data.isTrainingDay, reason: parsed.data.reason ?? null },
      create: parsed.data,
    });
    await logAudit(prisma, request.user, 'DAY_OVERRIDE', 'TrainingDayOverride', override.id, parsed.data as Record<string, unknown>);
    return reply.status(201).send({ ok: true, data: { override } });
  });

  app.delete('/rotation/overrides/:date', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { date } = request.params as { date: string };
    await prisma.trainingDayOverride.deleteMany({ where: { date } });
    return { ok: true, data: { deleted: true } };
  });

  app.post('/rotation/absences', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = rotationAbsenceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid absence record.' },
      });
    }
    const absence = await prisma.rotationAbsence.create({
      data: parsed.data,
      include: { member: { select: { id: true, displayName: true } } },
    });
    await logAudit(prisma, request.user, 'ABSENCE_ADD', 'RotationAbsence', absence.id, parsed.data as Record<string, unknown>);
    return reply.status(201).send({ ok: true, data: { absence } });
  });

  app.delete('/rotation/absences/:id', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { id } = request.params as { id: string };
    await prisma.rotationAbsence.deleteMany({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });

  // Generate fair upcoming rotation (idempotent — never overwrites published days)
  app.post('/rotation/generate', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = generateRotationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid generation range.' },
      });
    }

    const [settings, candidates, existingAssignments, overrides, absences] = await Promise.all([
      prisma.rotationSettings.upsert({
        where: { id: 'default' },
        update: {},
        create: { id: 'default', activeWeekdays: [0, 1, 2, 3, 4], studentsPerDay: 2 },
      }),
      prisma.cohortMember.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.dailyAssignment.findMany({
        include: { slots: { select: { memberId: true } } },
      }),
      prisma.trainingDayOverride.findMany(),
      prisma.rotationAbsence.findMany(),
    ]);

    const history = existingAssignments.flatMap((a) =>
      a.slots.map((s) => ({ date: a.date, memberId: s.memberId })),
    );
    const alreadyAssignedDates = new Set(existingAssignments.map((a) => a.date));
    const dayOverrides = new Map(overrides.map((o) => [o.date, o.isTrainingDay]));
    const activeWeekdays = Array.isArray(settings.activeWeekdays)
      ? (settings.activeWeekdays as number[])
      : [0, 1, 2, 3, 4];

    const planned = planFairRotation({
      candidates,
      existingHistory: history,
      alreadyAssignedDates,
      absences,
      activeWeekdays,
      dayOverrides,
      fromDate: parsed.data.fromDate,
      days: parsed.data.days,
      studentsPerDay: settings.studentsPerDay,
    });

    const createdIds: string[] = [];
    await prisma.$transaction(async (tx) => {
      for (const p of planned) {
        const assignment = await tx.dailyAssignment.create({
          data: {
            date: p.date,
            dateLabel: p.date,
            source: 'GENERATED',
            status: 'SCHEDULED',
            isPublished: true,
            slots: {
              create: p.memberIds.map((memberId, idx) => ({
                memberId,
                slotIndex: idx,
              })),
            },
          },
        });
        createdIds.push(assignment.id);
      }
    });

    await logAudit(prisma, request.user, 'ROTATION_GENERATE', 'DailyAssignment', null, {
      fromDate: parsed.data.fromDate,
      days: parsed.data.days,
      createdCount: createdIds.length,
    });

    return reply.status(201).send({
      ok: true,
      data: { createdCount: createdIds.length, planned },
    });
  });

  // Audited manual reassignment of a slot
  app.patch('/rotation/slots/:slotId/reassign', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { slotId } = request.params as { slotId: string };
    const parsed = reassignSlotSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide newMemberId and reason.' },
      });
    }

    const slot = await prisma.assignmentSlot.findUnique({ where: { id: slotId } });
    if (!slot) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Assignment slot not found.' },
      });
    }

    const duplicate = await prisma.assignmentSlot.findFirst({
      where: { assignmentId: slot.assignmentId, memberId: parsed.data.newMemberId },
    });
    if (duplicate) {
      return reply.status(409).send({
        ok: false,
        error: { code: 'DUPLICATE_MEMBER', message: 'That student is already assigned on this day.' },
      });
    }

    const updated = await prisma.assignmentSlot.update({
      where: { id: slotId },
      data: {
        reassignedFromId: slot.memberId,
        memberId: parsed.data.newMemberId,
        reassignReason: parsed.data.reason,
      },
      include: { member: true },
    });

    await logAudit(prisma, request.user, 'SLOT_REASSIGN', 'AssignmentSlot', slotId, {
      fromMemberId: slot.memberId,
      toMemberId: parsed.data.newMemberId,
      reason: parsed.data.reason,
    });

    return { ok: true, data: { slot: updated } };
  });

  // YouTube Video Submissions & Review
  app.post('/rotation/assignments/:id/videos', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = videoSubmissionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid YouTube submission.' },
      });
    }

    const assignment = await prisma.dailyAssignment.findUnique({ where: { id } });
    if (!assignment) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Daily assignment not found.' },
      });
    }

    const yt = parseYouTubeUrl(parsed.data.youtubeUrl);
    if (!yt) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'INVALID_YOUTUBE_URL', message: 'Could not extract a valid 11-character YouTube video ID.' },
      });
    }

    const submission = await prisma.videoSubmission.create({
      data: {
        assignmentId: id,
        slotId: parsed.data.slotId ?? null,
        youtubeUrl: yt.normalizedUrl,
        videoId: yt.videoId,
        thumbnailUrl: yt.thumbnailUrl,
        embedUrl: yt.embedUrl,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        problemKeys: parsed.data.problemIds,
        reviewStatus: 'SUBMITTED',
        submittedByRef: request.user!.nickname,
        source: 'MANUAL',
      },
    });

    await logAudit(prisma, request.user, 'VIDEO_SUBMIT', 'VideoSubmission', submission.id, {
      assignmentDate: assignment.date,
      videoId: yt.videoId,
    });

    return reply.status(201).send({ ok: true, data: { submission } });
  });

  app.patch('/rotation/videos/:videoId/review', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const { videoId } = request.params as { videoId: string };
    const parsed = videoReviewSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid review status.' },
      });
    }

    const existing = await prisma.videoSubmission.findUnique({ where: { id: videoId } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Video submission not found.' },
      });
    }

    const updated = await prisma.videoSubmission.update({
      where: { id: videoId },
      data: {
        reviewStatus: parsed.data.status,
        reviewNote: parsed.data.reviewNote ?? null,
        reviewedAt: new Date(),
      },
    });

    if (parsed.data.status === 'APPROVED') {
      await prisma.dailyAssignment.update({
        where: { id: existing.assignmentId },
        data: { status: 'COMPLETED' },
      });
    }

    await logAudit(prisma, request.user, 'VIDEO_REVIEW', 'VideoSubmission', videoId, {
      status: parsed.data.status,
      reviewNote: parsed.data.reviewNote ?? null,
    });

    return { ok: true, data: { submission: updated } };
  });

  app.get('/rotation/audit', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    return { ok: true, data: { logs } };
  });
}
