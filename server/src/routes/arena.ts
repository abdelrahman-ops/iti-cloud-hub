import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { PrismaClient, ProblemLifecycleStatus } from '@prisma/client';
import { z } from 'zod';
import { optionalSafeUrlSchema } from '@cloudhub/validation';
import type { AppEnv } from '../config/index.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { planFairRotation } from '../sync/rotationEngine.js';
import { exportProblemToGoogleSheet } from '../sync/sheetsWriter.js';
import { NotificationService } from '../lib/notifications.js';

const REVIEWER_ROLES = ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'COURSE_INSTRUCTOR', 'MODERATOR'] as const;

const arenaSubmitSchema = z.object({
  slotId: z.string().trim().optional().nullable(),
  solutionUrl: optionalSafeUrlSchema,
  attachmentAssetId: z.string().trim().max(120).optional().nullable(),
  language: z.string().trim().min(1).max(40).default('Python'),
  timeComplexity: z.string().trim().max(60).optional().nullable(),
  spaceComplexity: z.string().trim().max(60).optional().nullable(),
  approachSummary: z.string().trim().min(10, 'Explain your approach (at least 10 characters).').max(8000),
  edgeCases: z.string().trim().max(3000).optional().nullable(),
  videoUrl: optionalSafeUrlSchema,
  isDraft: z.boolean().default(false),
});

const arenaReviewSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'NEEDS_CHANGES', 'ACCEPTED', 'REJECTED']),
  feedback: z.string().trim().max(4000).optional().nullable(),
});

const scoringConfigUpdateSchema = z.object({
  acceptedSolutionPoints: z.coerce.number().int().min(0).max(5000),
  acceptedVideoPoints: z.coerce.number().int().min(0).max(5000),
  helpfulReviewPoints: z.coerce.number().int().min(0).max(1000),
  improvementPoints: z.coerce.number().int().min(0).max(1000),
});

const ledgerAdjustSchema = z.object({
  userId: z.string().trim().min(1),
  category: z.enum(['MANUAL_ADJUSTMENT', 'REVERSAL']),
  points: z.coerce.number().int().min(-5000).max(5000),
  reason: z.string().trim().min(4, 'Audit reason is required.').max(500),
  problemId: z.string().trim().optional().nullable(),
});

const previewAssignSchema = z.object({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.coerce.number().int().min(1).max(30).default(7),
});

const overrideAssignSchema = z.object({
  slotId: z.string().trim().min(1),
  newMemberId: z.string().trim().min(1),
  reason: z.string().trim().min(4, 'Reason is required for manual overrides.').max(300),
});

const createArenaProblemSchema = z.object({
  title: z.string().trim().min(2).max(180),
  externalUrl: optionalSafeUrlSchema,
  description: z.string().trim().max(4000).optional().nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'UNKNOWN']).default('UNKNOWN'),
  topic: z.string().trim().max(120).optional().nullable(),
  weekLabel: z.string().trim().max(80).optional().nullable(),
  assignmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  assignedMemberId: z.string().trim().optional().nullable(),
  forceDuplicate: z.boolean().default(false),
  exportToSheet: z.boolean().default(true),
});

function normalizeProblemUrl(url?: string | null): string | null {
  if (!url?.trim()) return null;
  try {
    const u = new URL(url.trim());
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '').toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

async function getScoringConfig(prisma: PrismaClient) {
  return prisma.arenaScoringConfig.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      acceptedSolutionPoints: 100,
      acceptedVideoPoints: 50,
      helpfulReviewPoints: 15,
      improvementPoints: 10,
    },
  });
}

function getTodayIso(tz = 'Africa/Cairo'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: tz,
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export async function registerArenaRoutes(app: FastifyInstance, prisma: PrismaClient, env: AppEnv) {
  const notifications = new NotificationService(prisma);

  // ===========================================================================
  // 1. Arena Overview (Today's 2 Problems, Personal Stats, Top Leaderboard)
  // ===========================================================================
  app.get('/arena/overview', async (request) => {
    const todayIso = getTodayIso();
    const [todayAssignment, totalProblems, acceptedProblems, scoringConfig, ledgerGroups] =
      await Promise.all([
        prisma.dailyAssignment.findFirst({
          where: { date: { lte: todayIso }, isPublished: true },
          include: {
            slots: {
              include: { member: true },
              orderBy: { slotIndex: 'asc' },
            },
          },
          orderBy: { date: 'desc' },
        }),
        prisma.problem.count({ where: { isArchived: false } }),
        prisma.problem.count({ where: { isArchived: false, lifecycleStatus: 'ACCEPTED' } }),
        getScoringConfig(prisma),
        prisma.pointsLedger.groupBy({
          by: ['userId'],
          _sum: { points: true },
          orderBy: { _sum: { points: 'desc' } },
          take: 10,
        }),
      ]);

    const userIds = ledgerGroups.map((g) => g.userId);
    const users = userIds.length
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, nickname: true, avatar: true, avatarUrl: true, title: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    const topStandings = ledgerGroups.map((g, idx) => ({
      rank: idx + 1,
      user: userMap.get(g.userId) ?? { id: g.userId, nickname: 'Student', avatar: 'penguin', avatarUrl: null, title: '' },
      points: g._sum.points ?? 0,
    }));

    let myStats: Record<string, unknown> | null = null;
    if (request.user) {
      const [mySubmissions, myPointsAgg, myReviews] = await Promise.all([
        prisma.arenaSubmission.findMany({
          where: { userId: request.user.id },
          select: { id: true, problemId: true, reviewStatus: true, videoUrl: true },
        }),
        prisma.pointsLedger.aggregate({
          where: { userId: request.user.id },
          _sum: { points: true },
        }),
        prisma.arenaSubmission.count({
          where: { reviewerId: request.user.id, reviewedAt: { not: null } },
        }),
      ]);

      const acceptedSubs = mySubmissions.filter((s) => s.reviewStatus === 'ACCEPTED');
      const acceptedVideos = acceptedSubs.filter((s) => Boolean(s.videoUrl)).length;
      const distinctProblems = new Set(mySubmissions.map((s) => s.problemId)).size;
      const distinctAccepted = new Set(acceptedSubs.map((s) => s.problemId)).size;

      myStats = {
        totalPoints: myPointsAgg._sum.points ?? 0,
        submissionsCount: mySubmissions.length,
        problemsAttempted: distinctProblems,
        problemsAccepted: distinctAccepted,
        videosAccepted: acceptedVideos,
        reviewsCompleted: myReviews,
        acceptanceRate:
          mySubmissions.length > 0
            ? Math.round((acceptedSubs.length / mySubmissions.length) * 100)
            : 0,
      };
    }

    return {
      ok: true,
      data: {
        todayAssignment,
        counts: { totalProblems, acceptedProblems },
        scoringConfig,
        topStandings,
        myStats,
      },
    };
  });

  // ===========================================================================
  // 2. Searchable Problem Archive & Problem Detail
  // ===========================================================================
  app.get('/arena/problems', async (request) => {
    const q = (request.query as {
      search?: string;
      status?: string;
      difficulty?: string;
      weekLabel?: string;
      topic?: string;
      page?: string;
      limit?: string;
    }) ?? {};

    const page = Math.max(1, Number.parseInt(q.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(q.limit || '30', 10) || 30));

    const where: Record<string, unknown> = { isArchived: false };
    if (q.status && q.status !== 'ALL') where.lifecycleStatus = q.status;
    if (q.difficulty && q.difficulty !== 'ALL') where.difficulty = q.difficulty;
    if (q.weekLabel && q.weekLabel !== 'ALL') where.weekLabel = q.weekLabel;
    if (q.topic && q.topic !== 'ALL') where.topic = q.topic;
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { topic: { contains: s, mode: 'insensitive' } },
        { externalKey: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [problems, total, weekGroups] = await Promise.all([
      prisma.problem.findMany({
        where,
        include: {
          _count: { select: { arenaSubmissions: true } },
        },
        orderBy: [{ weekLabel: 'desc' }, { sourceRowNumber: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.problem.count({ where }),
      prisma.problem.findMany({
        where: { isArchived: false, weekLabel: { not: null } },
        distinct: ['weekLabel'],
        select: { weekLabel: true },
        orderBy: { weekLabel: 'asc' },
      }),
    ]);

    return {
      ok: true,
      data: {
        problems,
        weeks: weekGroups.map((w) => w.weekLabel).filter(Boolean),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      },
    };
  });

  app.get('/arena/problems/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const problem = await prisma.problem.findUnique({
      where: { id },
      include: {
        problemSet: { select: { id: true, title: true, weekLabel: true } },
      },
    });
    if (!problem) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Problem not found.' } });
    }

    const isReviewer = Boolean(request.user && REVIEWER_ROLES.includes(request.user.role as (typeof REVIEWER_ROLES)[number]));
    const [slots, submissions] = await Promise.all([
      prisma.assignmentSlot.findMany({
        where: { OR: [{ problemId: problem.id }, { problemExternalKey: problem.externalKey }] },
        include: {
          assignment: { select: { date: true, dateLabel: true } },
          member: { select: { id: true, displayName: true, avatar: true } },
          solves: {
            include: { member: { select: { id: true, displayName: true, avatar: true } } },
            orderBy: { member: { sortOrder: 'asc' } },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      request.user
        ? prisma.arenaSubmission.findMany({
            where: isReviewer
              ? { problemId: problem.id }
              : {
                  problemId: problem.id,
                  OR: [{ userId: request.user.id }, { reviewStatus: 'ACCEPTED' }],
                },
            include: {
              user: { select: { id: true, nickname: true, avatar: true, avatarUrl: true } },
            },
            orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
          })
        : [],
    ]);

    // Strip private reviewer feedback on other students' submissions unless caller is a reviewer or owner
    const sanitizedSubmissions = submissions.map((s) => {
      if (isReviewer || s.userId === request.user?.id) return s;
      return { ...s, reviewFeedback: null };
    });

    const cohortSolves = slots.flatMap((s) =>
      s.solves.map((sv) => ({
        memberId: sv.memberId,
        memberName: sv.member.displayName,
        solved: sv.solved,
        verificationStatus: sv.verificationStatus,
        isAssignedSolver: sv.memberId === s.memberId,
      })),
    );

    return {
      ok: true,
      data: {
        problem,
        assignments: slots.map(({ solves: _solves, ...rest }) => rest),
        cohortSolves,
        submissions: sanitizedSubmissions,
        canReview: isReviewer,
      },
    };
  });

  // Create Problem (Pool or Immediate Assignment + Duplicate Detection + Sheets Export)
  app.post('/arena/problems', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const parsed = createArenaProblemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid problem.' },
      });
    }

    const normUrl = normalizeProblemUrl(parsed.data.externalUrl);
    if (!parsed.data.forceDuplicate) {
      const existingProblems = await prisma.problem.findMany({
        where: { isArchived: false },
        select: { id: true, title: true, externalUrl: true },
        take: 500,
      });
      const urlDup = normUrl
        ? existingProblems.find((p) => normalizeProblemUrl(p.externalUrl) === normUrl)
        : null;
      if (urlDup) {
        return reply.status(409).send({
          ok: false,
          error: {
            code: 'DUPLICATE_PROBLEM_URL',
            message: `A problem with this URL already exists: "${urlDup.title}".`,
            details: { existingId: urlDup.id, title: urlDup.title },
          },
        });
      }
    }

    // Ensure problemSet exists
    const integration = await prisma.externalIntegration.findUnique({ where: { key: 'problems-main' } });
    let problemSet = await prisma.problemSet.findFirst({
      where: parsed.data.weekLabel ? { weekLabel: parsed.data.weekLabel } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    if (!problemSet && integration) {
      problemSet = await prisma.problemSet.create({
        data: {
          integrationId: integration.id,
          externalKey: `manual:${parsed.data.weekLabel || 'pool'}:${randomUUID().slice(0, 8)}`,
          title: parsed.data.weekLabel || 'Manual Arena Pool',
          weekLabel: parsed.data.weekLabel || null,
        },
      });
    }
    if (!problemSet) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'NO_PROBLEM_SET', message: 'Run initial seed or sync before creating problems.' },
      });
    }

    const assignNow = Boolean(parsed.data.assignmentDate && parsed.data.assignedMemberId);
    const created = await prisma.$transaction(async (tx) => {
      const prob = await tx.problem.create({
        data: {
          problemSetId: problemSet!.id,
          externalKey: `arena:${randomUUID().slice(0, 12)}`,
          title: parsed.data.title,
          description: parsed.data.description ?? null,
          difficulty: parsed.data.difficulty,
          topic: parsed.data.topic ?? null,
          weekLabel: parsed.data.weekLabel ?? null,
          externalUrl: parsed.data.externalUrl ?? null,
          lifecycleStatus: assignNow ? 'ASSIGNED' : 'AVAILABLE',
          assignedAt: assignNow ? new Date() : null,
        },
      });

      let assignedMemberName: string | null = null;
      if (assignNow && parsed.data.assignmentDate && parsed.data.assignedMemberId) {
        const settings = await tx.rotationSettings.findUnique({ where: { id: 'default' } });
        const maxPerDay = settings?.studentsPerDay ?? 2;

        const day = await tx.dailyAssignment.upsert({
          where: { date: parsed.data.assignmentDate },
          update: {},
          create: { date: parsed.data.assignmentDate, source: 'MANUAL', status: 'SCHEDULED', isPublished: true },
          include: { slots: true },
        });
        if (day.slots.length >= maxPerDay) {
          throw new Error(`DAILY_LIMIT_REACHED:${maxPerDay}`);
        }
        if (day.slots.some((s) => s.memberId === parsed.data.assignedMemberId)) {
          throw new Error('STUDENT_ALREADY_ASSIGNED_TODAY');
        }
        const member = await tx.cohortMember.findUnique({ where: { id: parsed.data.assignedMemberId } });
        assignedMemberName = member?.displayName ?? null;

        await tx.assignmentSlot.create({
          data: {
            assignmentId: day.id,
            memberId: parsed.data.assignedMemberId,
            slotIndex: day.slots.length,
            slotStatus: 'SCHEDULED',
            problemId: prob.id,
            problemTitle: prob.title,
            problemUrl: prob.externalUrl,
            problemExternalKey: prob.externalKey,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          action: 'ARENA_PROBLEM_CREATED',
          entityType: 'Problem',
          entityId: prob.id,
          details: { title: prob.title, assignNow },
        },
      });

      return { prob, assignedMemberName };
    }).catch((err: Error) => {
      if (err.message.startsWith('DAILY_LIMIT_REACHED:')) {
        return { error: `Daily assignment limit (${err.message.split(':')[1]}) already reached for ${parsed.data.assignmentDate}.` };
      }
      if (err.message === 'STUDENT_ALREADY_ASSIGNED_TODAY') {
        return { error: 'That student is already assigned on this date.' };
      }
      throw err;
    });

    if ('error' in created) {
      return reply.status(409).send({ ok: false, error: { code: 'ASSIGNMENT_CONFLICT', message: created.error } });
    }

    let sheetExport = null;
    if (assignNow && parsed.data.exportToSheet && created.assignedMemberName) {
      sheetExport = await exportProblemToGoogleSheet(env, {
        tabTitle: parsed.data.weekLabel,
        dateLabel: parsed.data.assignmentDate!,
        presenterName: created.assignedMemberName,
        problemTitleOrUrl: created.prob.externalUrl || created.prob.title,
      });
    }

    return reply.status(201).send({ ok: true, data: { problem: created.prob, sheetExport } });
  });

  app.post('/arena/problems/:id/export-sheet', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const { id } = request.params as { id: string };
    const problem = await prisma.problem.findUnique({ where: { id } });
    if (!problem) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Problem not found.' } });
    }
    const slot = await prisma.assignmentSlot.findFirst({
      where: { OR: [{ problemId: problem.id }, { problemExternalKey: problem.externalKey }] },
      include: { assignment: true, member: true },
      orderBy: { createdAt: 'desc' },
    });
    const result = await exportProblemToGoogleSheet(env, {
      tabTitle: problem.sourceTabTitle || problem.weekLabel,
      dateLabel: slot?.assignment.dateLabel || slot?.assignment.date || getTodayIso(),
      presenterName: slot?.member.displayName || 'Unassigned',
      problemTitleOrUrl: problem.externalUrl || problem.title,
    });
    return { ok: result.exported, data: result };
  });

  // ===========================================================================
  // 3. Fair Daily Assignment Preview & Publish (2 problems/day across 22 students)
  // ===========================================================================
  app.post('/arena/assignments/preview', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const parsed = previewAssignSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide valid fromDate (YYYY-MM-DD) and days (1-30).' },
      });
    }

    const [settings, members, existingAssignments, absences, overrides, availableProblems] =
      await Promise.all([
        prisma.rotationSettings.findUnique({ where: { id: 'default' } }),
        prisma.cohortMember.findMany({
          where: { isActive: true, leadershipRole: { not: 'SUPERVISOR' } },
          orderBy: [{ sortOrder: 'asc' }, { displayName: 'asc' }],
        }),
        prisma.dailyAssignment.findMany({
          include: { slots: { select: { memberId: true } } },
          orderBy: { date: 'asc' },
        }),
        prisma.rotationAbsence.findMany(),
        prisma.trainingDayOverride.findMany(),
        prisma.problem.findMany({
          where: { isArchived: false, lifecycleStatus: 'AVAILABLE' },
          orderBy: [{ weekLabel: 'asc' }, { sourceRowNumber: 'asc' }],
        }),
      ]);

    const studentsPerDay = settings?.studentsPerDay ?? 2;
    if (members.length < studentsPerDay) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'INCOMPLETE_ROSTER',
          message: `Need at least ${studentsPerDay} active students in the roster (currently ${members.length}).`,
        },
      });
    }

    const activeWeekdays = Array.isArray(settings?.activeWeekdays)
      ? (settings!.activeWeekdays as number[])
      : [0, 1, 2, 3, 4];
    const alreadyAssignedDates = new Set(existingAssignments.map((a) => a.date));
    const history = existingAssignments.flatMap((a) =>
      a.slots.map((s) => ({ date: a.date, memberId: s.memberId })),
    );
    const dayOverrides = new Map(overrides.map((o) => [o.date, o.isTrainingDay]));

    const plan = planFairRotation({
      candidates: members.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        isActive: m.isActive,
        sortOrder: m.sortOrder,
      })),
      existingHistory: history,
      alreadyAssignedDates,
      absences,
      activeWeekdays,
      dayOverrides,
      fromDate: parsed.data.fromDate,
      days: parsed.data.days,
      studentsPerDay,
    });

    const turnCounts = new Map<string, number>();
    for (const m of members) turnCounts.set(m.id, 0);
    for (const h of history) turnCounts.set(h.memberId, (turnCounts.get(h.memberId) ?? 0) + 1);

    const memberMap = new Map(members.map((m) => [m.id, m]));
    let probCursor = 0;
    const previewDays = plan.map((p) => {
      const slots = p.memberIds.map((mId, slotIdx) => {
        const problem = availableProblems[probCursor++] ?? null;
        const m = memberMap.get(mId);
        const turns = turnCounts.get(mId) ?? 0;
        turnCounts.set(mId, turns + 1);
        return {
          slotIndex: slotIdx,
          memberId: mId,
          memberName: m?.displayName ?? mId,
          priorTurns: turns,
          reason: `Lowest cumulative turns (${turns}) and longest rest interval`,
          problem: problem
            ? { id: problem.id, title: problem.title, externalKey: problem.externalKey, externalUrl: problem.externalUrl }
            : null,
        };
      });
      return { date: p.date, slots };
    });

    const countsArr = Array.from(turnCounts.values());
    const minTurns = countsArr.length ? Math.min(...countsArr) : 0;
    const maxTurns = countsArr.length ? Math.max(...countsArr) : 0;

    return {
      ok: true,
      data: {
        previewDays,
        availableProblemsCount: availableProblems.length,
        requiredProblemsCount: previewDays.length * studentsPerDay,
        fairnessSummary: {
          minTurns,
          maxTurns,
          spread: maxTurns - minTurns,
          imbalanced: maxTurns - minTurns > 1,
        },
      },
    };
  });

  app.post('/arena/assignments/publish', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const parsed = previewAssignSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid publish request.' } });
    }

    const [settings, members, existingAssignments, absences, overrides, availableProblems] =
      await Promise.all([
        prisma.rotationSettings.findUnique({ where: { id: 'default' } }),
        prisma.cohortMember.findMany({
          where: { isActive: true, leadershipRole: { not: 'SUPERVISOR' } },
          orderBy: [{ sortOrder: 'asc' }, { displayName: 'asc' }],
        }),
        prisma.dailyAssignment.findMany({
          include: { slots: { select: { memberId: true } } },
          orderBy: { date: 'asc' },
        }),
        prisma.rotationAbsence.findMany(),
        prisma.trainingDayOverride.findMany(),
        prisma.problem.findMany({
          where: { isArchived: false, lifecycleStatus: 'AVAILABLE' },
          orderBy: [{ weekLabel: 'asc' }, { sourceRowNumber: 'asc' }],
        }),
      ]);

    const studentsPerDay = settings?.studentsPerDay ?? 2;
    if (members.length < studentsPerDay) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'INCOMPLETE_ROSTER', message: 'Roster is incomplete for daily assignment.' },
      });
    }

    const activeWeekdays = Array.isArray(settings?.activeWeekdays)
      ? (settings!.activeWeekdays as number[])
      : [0, 1, 2, 3, 4];
    const alreadyAssignedDates = new Set(existingAssignments.map((a) => a.date));
    const history = existingAssignments.flatMap((a) =>
      a.slots.map((s) => ({ date: a.date, memberId: s.memberId })),
    );
    const dayOverrides = new Map(overrides.map((o) => [o.date, o.isTrainingDay]));

    const plan = planFairRotation({
      candidates: members,
      existingHistory: history,
      alreadyAssignedDates,
      absences,
      activeWeekdays,
      dayOverrides,
      fromDate: parsed.data.fromDate,
      days: parsed.data.days,
      studentsPerDay,
    });

    if (availableProblems.length < plan.length * studentsPerDay) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'INSUFFICIENT_PROBLEMS',
          message: `Need ${plan.length * studentsPerDay} available problems, but only ${availableProblems.length} are unassigned.`,
        },
      });
    }

    const createdDates: string[] = [];
    await prisma.$transaction(async (tx) => {
      let probIdx = 0;
      for (const day of plan) {
        const assignment = await tx.dailyAssignment.create({
          data: {
            date: day.date,
            source: 'GENERATED',
            status: 'SCHEDULED',
            isPublished: true,
          },
        });
        for (let slotIdx = 0; slotIdx < day.memberIds.length; slotIdx += 1) {
          const problem = availableProblems[probIdx++];
          await tx.assignmentSlot.create({
            data: {
              assignmentId: assignment.id,
              memberId: day.memberIds[slotIdx],
              slotIndex: slotIdx,
              slotStatus: 'SCHEDULED',
              problemId: problem.id,
              problemTitle: problem.title,
              problemUrl: problem.externalUrl,
              problemExternalKey: problem.externalKey,
            },
          });
          await tx.problem.update({
            where: { id: problem.id },
            data: {
              lifecycleStatus: 'ASSIGNED',
              assignedAt: new Date(),
            },
          });
        }
        createdDates.push(day.date);
      }
      await tx.auditLog.create({
        data: {
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          action: 'ARENA_ASSIGNMENTS_PUBLISHED',
          entityType: 'DailyAssignment',
          details: { dates: createdDates },
        },
      });
    });

    return reply.status(201).send({ ok: true, data: { publishedDates: createdDates } });
  });

  app.post('/arena/assignments/override', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const parsed = overrideAssignSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid override.' },
      });
    }

    const slot = await prisma.assignmentSlot.findUnique({ where: { id: parsed.data.slotId } });
    if (!slot) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Assignment slot not found.' } });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.assignmentSlot.update({
        where: { id: slot.id },
        data: {
          reassignedFromId: slot.memberId,
          memberId: parsed.data.newMemberId,
          reassignReason: parsed.data.reason,
        },
        include: { member: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          action: 'ARENA_SLOT_OVERRIDE',
          entityType: 'AssignmentSlot',
          entityId: slot.id,
          details: {
            fromMemberId: slot.memberId,
            toMemberId: parsed.data.newMemberId,
            reason: parsed.data.reason,
          },
        },
      });
      return next;
    });

    return { ok: true, data: { slot: updated } };
  });

  // ===========================================================================
  // 4. Structured Submissions & Reviewer Workflow (Preserves All Versions)
  // ===========================================================================
  app.post('/arena/problems/:id/submissions', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const problem = await prisma.problem.findUnique({ where: { id } });
    if (!problem) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Problem not found.' } });
    }

    const parsed = arenaSubmitSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid submission.' },
      });
    }

    if (!parsed.data.isDraft && !parsed.data.solutionUrl && !parsed.data.attachmentAssetId) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'SOLUTION_REQUIRED',
          message: 'Provide a solution URL or upload a solution file via Cloudinary.',
        },
      });
    }

    const submission = await prisma.$transaction(async (tx) => {
      const latest = await tx.arenaSubmission.findFirst({
        where: { problemId: problem.id, userId: request.user!.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (latest?.version ?? 0) + 1;

      const created = await tx.arenaSubmission.create({
        data: {
          problemId: problem.id,
          slotId: parsed.data.slotId ?? null,
          userId: request.user!.id,
          memberId: request.user!.rosterMemberId ?? null,
          version,
          solutionUrl: parsed.data.solutionUrl ?? null,
          attachmentAssetId: parsed.data.attachmentAssetId ?? null,
          language: parsed.data.language,
          timeComplexity: parsed.data.timeComplexity ?? null,
          spaceComplexity: parsed.data.spaceComplexity ?? null,
          approachSummary: parsed.data.approachSummary,
          edgeCases: parsed.data.edgeCases ?? null,
          videoUrl: parsed.data.videoUrl ?? null,
          reviewStatus: parsed.data.isDraft ? 'DRAFT' : 'SUBMITTED',
          submittedAt: parsed.data.isDraft ? null : new Date(),
        },
      });

      if (!parsed.data.isDraft) {
        const nextLifecycle: ProblemLifecycleStatus = parsed.data.videoUrl
          ? 'VIDEO_SUBMITTED'
          : 'SOLUTION_SUBMITTED';
        if (problem.lifecycleStatus !== 'ACCEPTED') {
          await tx.problem.update({
            where: { id: problem.id },
            data: { lifecycleStatus: nextLifecycle },
          });
        }
      }

      return created;
    });

    return reply.status(201).send({ ok: true, data: { submission } });
  });

  app.patch('/arena/submissions/:submissionId/review', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const { submissionId } = request.params as { submissionId: string };
    const parsed = arenaReviewSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid review payload.' } });
    }

    const existing = await prisma.arenaSubmission.findUnique({
      where: { id: submissionId },
      include: { problem: true },
    });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Submission not found.' } });
    }
    if (existing.userId === request.user!.id && request.user!.role !== 'ADMIN') {
      return reply.status(403).send({
        ok: false,
        error: { code: 'SELF_REVIEW_FORBIDDEN', message: 'You cannot review your own submission.' },
      });
    }

    const config = await getScoringConfig(prisma);

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.arenaSubmission.update({
        where: { id: submissionId },
        data: {
          reviewStatus: parsed.data.status,
          reviewFeedback: parsed.data.feedback ?? null,
          reviewerId: request.user!.id,
          reviewerName: request.user!.nickname,
          reviewedAt: new Date(),
        },
      });

      const nextLifecycle: ProblemLifecycleStatus =
        parsed.data.status === 'ACCEPTED'
          ? 'ACCEPTED'
          : parsed.data.status === 'REJECTED'
            ? 'REJECTED'
            : parsed.data.status === 'NEEDS_CHANGES'
              ? 'NEEDS_CHANGES'
              : 'UNDER_REVIEW';

      await tx.problem.update({
        where: { id: existing.problemId },
        data: { lifecycleStatus: nextLifecycle },
      });

      // Award points ONLY when ACCEPTED (never on rejected/pending/click-only)
      if (parsed.data.status === 'ACCEPTED') {
        const priorNeedsChanges = await tx.arenaSubmission.count({
          where: {
            problemId: existing.problemId,
            userId: existing.userId,
            reviewStatus: 'NEEDS_CHANGES',
            version: { lt: existing.version },
          },
        });

        await tx.pointsLedger.upsert({
          where: { dedupeKey: `arena_sol:${existing.problemId}:${existing.userId}` },
          update: {},
          create: {
            userId: existing.userId,
            memberId: existing.memberId,
            problemId: existing.problemId,
            submissionId: existing.id,
            category: 'ACCEPTED_SOLUTION',
            points: config.acceptedSolutionPoints,
            reason: `Accepted solution for "${existing.problem.title}"`,
            awardedById: request.user!.id,
            awardedByName: request.user!.nickname,
            dedupeKey: `arena_sol:${existing.problemId}:${existing.userId}`,
          },
        });

        if (existing.videoUrl) {
          await tx.pointsLedger.upsert({
            where: { dedupeKey: `arena_vid:${existing.problemId}:${existing.userId}` },
            update: {},
            create: {
              userId: existing.userId,
              memberId: existing.memberId,
              problemId: existing.problemId,
              submissionId: existing.id,
              category: 'ACCEPTED_VIDEO',
              points: config.acceptedVideoPoints,
              reason: `Accepted explanation video for "${existing.problem.title}"`,
              awardedById: request.user!.id,
              awardedByName: request.user!.nickname,
              dedupeKey: `arena_vid:${existing.problemId}:${existing.userId}`,
            },
          });
        }

        if (priorNeedsChanges > 0) {
          await tx.pointsLedger.upsert({
            where: { dedupeKey: `arena_imp:${existing.problemId}:${existing.userId}` },
            update: {},
            create: {
              userId: existing.userId,
              memberId: existing.memberId,
              problemId: existing.problemId,
              submissionId: existing.id,
              category: 'IMPROVEMENT',
              points: config.improvementPoints,
              reason: `Improved submission after feedback on "${existing.problem.title}"`,
              awardedById: request.user!.id,
              awardedByName: request.user!.nickname,
              dedupeKey: `arena_imp:${existing.problemId}:${existing.userId}`,
            },
          });
        }

        if (request.user!.id !== existing.userId) {
          await tx.pointsLedger.upsert({
            where: { dedupeKey: `arena_rev:${existing.id}:${request.user!.id}` },
            update: {},
            create: {
              userId: request.user!.id,
              memberId: request.user!.rosterMemberId ?? null,
              problemId: existing.problemId,
              submissionId: existing.id,
              category: 'HELPFUL_REVIEW',
              points: config.helpfulReviewPoints,
              reason: `Reviewed submission v${existing.version} for "${existing.problem.title}"`,
              awardedById: request.user!.id,
              awardedByName: request.user!.nickname,
              dedupeKey: `arena_rev:${existing.id}:${request.user!.id}`,
            },
          });
        }
      }

      return sub;
    });

    await notifications.dispatch({
      userIds: [existing.userId],
      type: 'ANNOUNCEMENT',
      title: `Arena Review: ${existing.problem.title}`,
      body: `Submission v${existing.version} marked ${parsed.data.status.replace(/_/g, ' ')}.`,
      link: `/arena/problems/${existing.problemId}`,
      dedupeKeyPrefix: `arena_review:${existing.id}:${parsed.data.status}`,
    });

    return { ok: true, data: { submission: updated } };
  });

  // ===========================================================================
  // 5. Codeforces-Inspired Leaderboards & Configurable Scoring
  // ===========================================================================
  app.get('/arena/leaderboards', async () => {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [allEntries, users, submissions] = await Promise.all([
      prisma.pointsLedger.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.user.findMany({
        select: { id: true, nickname: true, avatar: true, avatarUrl: true, title: true, role: true },
      }),
      prisma.arenaSubmission.findMany({
        select: { userId: true, reviewStatus: true, videoUrl: true, reviewerId: true },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const statsByUser = new Map<
      string,
      {
        overallPoints: number;
        weeklyPoints: number;
        solverPoints: number;
        videoPoints: number;
        reviewPoints: number;
        acceptedSolutions: number;
        acceptedVideos: number;
        reviewsCompleted: number;
        totalSubmissions: number;
      }
    >();

    const ensure = (uid: string) => {
      let row = statsByUser.get(uid);
      if (!row) {
        row = {
          overallPoints: 0,
          weeklyPoints: 0,
          solverPoints: 0,
          videoPoints: 0,
          reviewPoints: 0,
          acceptedSolutions: 0,
          acceptedVideos: 0,
          reviewsCompleted: 0,
          totalSubmissions: 0,
        };
        statsByUser.set(uid, row);
      }
      return row;
    };

    for (const entry of allEntries) {
      const s = ensure(entry.userId);
      s.overallPoints += entry.points;
      if (entry.createdAt >= weekAgo) s.weeklyPoints += entry.points;
      if (entry.category === 'ACCEPTED_SOLUTION' || entry.category === 'IMPROVEMENT') {
        s.solverPoints += entry.points;
      }
      if (entry.category === 'ACCEPTED_VIDEO') s.videoPoints += entry.points;
      if (entry.category === 'HELPFUL_REVIEW') s.reviewPoints += entry.points;
    }

    for (const sub of submissions) {
      const s = ensure(sub.userId);
      s.totalSubmissions += 1;
      if (sub.reviewStatus === 'ACCEPTED') {
        s.acceptedSolutions += 1;
        if (sub.videoUrl) s.acceptedVideos += 1;
      }
      if (sub.reviewerId) {
        ensure(sub.reviewerId).reviewsCompleted += 1;
      }
    }

    const rows = Array.from(statsByUser.entries()).map(([userId, stats]) => ({
      user: userMap.get(userId) ?? { id: userId, nickname: 'Student', avatar: 'penguin', avatarUrl: null, title: '' },
      ...stats,
      acceptanceRate:
        stats.totalSubmissions > 0
          ? Math.round((stats.acceptedSolutions / stats.totalSubmissions) * 100)
          : 0,
    }));

    return {
      ok: true,
      data: {
        overall: [...rows].sort((a, b) => b.overallPoints - a.overallPoints),
        weekly: [...rows].sort((a, b) => b.weeklyPoints - a.weeklyPoints),
        solvers: [...rows].sort((a, b) => b.solverPoints - a.solverPoints || b.acceptedSolutions - a.acceptedSolutions),
        videos: [...rows].sort((a, b) => b.videoPoints - a.videoPoints || b.acceptedVideos - a.acceptedVideos),
        reviews: [...rows].sort((a, b) => b.reviewPoints - a.reviewPoints || b.reviewsCompleted - a.reviewsCompleted),
      },
    };
  });

  app.get('/arena/scoring-config', async () => {
    const config = await getScoringConfig(prisma);
    return { ok: true, data: { config } };
  });

  app.patch('/arena/scoring-config', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR'])) return;
    const parsed = scoringConfigUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid scoring weights.' } });
    }
    const config = await prisma.arenaScoringConfig.upsert({
      where: { id: 'default' },
      update: { ...parsed.data, updatedById: request.user!.id },
      create: { id: 'default', ...parsed.data, updatedById: request.user!.id },
    });
    await prisma.auditLog.create({
      data: {
        actorId: request.user!.id,
        actorName: request.user!.nickname,
        action: 'ARENA_SCORING_UPDATED',
        entityType: 'ArenaScoringConfig',
        entityId: 'default',
        details: parsed.data,
      },
    });
    return { ok: true, data: { config } };
  });

  app.post('/arena/ledger/adjust', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR'])) return;
    const parsed = ledgerAdjustSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid adjustment.' },
      });
    }
    const entry = await prisma.$transaction(async (tx) => {
      const created = await tx.pointsLedger.create({
        data: {
          userId: parsed.data.userId,
          problemId: parsed.data.problemId ?? null,
          category: parsed.data.category,
          points: parsed.data.points,
          reason: parsed.data.reason,
          awardedById: request.user!.id,
          awardedByName: request.user!.nickname,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          action: 'ARENA_POINTS_ADJUSTED',
          entityType: 'PointsLedger',
          entityId: created.id,
          details: parsed.data,
        },
      });
      return created;
    });
    return reply.status(201).send({ ok: true, data: { entry } });
  });

  const updateArenaProblemSchema = z.object({
    title: z.string().trim().min(2).max(180).optional(),
    externalUrl: optionalSafeUrlSchema.optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    statement: z.string().trim().max(8000).optional().nullable(),
    difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'UNKNOWN']).optional(),
    topic: z.string().trim().max(120).optional().nullable(),
    weekLabel: z.string().trim().max(80).optional().nullable(),
    lifecycleStatus: z
      .enum([
        'AVAILABLE',
        'ASSIGNED',
        'SOLUTION_SUBMITTED',
        'VIDEO_SUBMITTED',
        'UNDER_REVIEW',
        'ACCEPTED',
        'REJECTED',
        'NEEDS_CHANGES',
        'OVERDUE',
        'CANCELLED',
      ])
      .optional(),
  });

  app.patch('/arena/problems/:id', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.problem.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem not found.' },
      });
    }
    const parsed = updateArenaProblemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid problem update.',
        },
      });
    }
    const updated = await prisma.problem.update({
      where: { id },
      data: parsed.data,
    });
    await prisma.auditLog.create({
      data: {
        actorId: request.user!.id,
        actorName: request.user!.nickname,
        action: 'ARENA_PROBLEM_UPDATED',
        entityType: 'Problem',
        entityId: id,
        details: parsed.data,
      },
    });
    return { ok: true, data: { problem: updated } };
  });

  app.delete('/arena/problems/:id', async (request, reply) => {
    if (!requireRole(request, reply, [...REVIEWER_ROLES])) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.problem.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem not found.' },
      });
    }
    await prisma.$transaction(async (tx) => {
      await tx.problem.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          action: 'ARENA_PROBLEM_DELETED',
          entityType: 'Problem',
          entityId: id,
          details: { title: existing.title, externalKey: existing.externalKey },
        },
      });
    });
    return { ok: true, data: { deletedId: id } };
  });
}
