import type { FastifyInstance } from 'fastify';
import type { PrismaClient, Prisma } from '@prisma/client';
import { createHelpRequestSchema, updateProblemProgressSchema } from '@cloudhub/validation';
import { requireAuth, unlockAchievement } from '../lib/auth.js';

export async function registerProblemRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/problems/stats', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const userId = request.user!.id;

    const [total, records] = await Promise.all([
      prisma.problem.count({ where: { isArchived: false } }),
      prisma.problemProgress.findMany({
        where: { userId, problem: { isArchived: false } },
        select: { status: true, solvedAt: true, updatedAt: true },
      }),
    ]);

    const byStatus: Record<string, number> = {
      NOT_STARTED: 0,
      IN_PROGRESS: 0,
      SOLVED: 0,
      NEED_HELP: 0,
      REVIEWED: 0,
    };
    let solvedThisWeek = 0;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    for (const r of records) {
      byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      if ((r.status === 'SOLVED' || r.status === 'REVIEWED') && r.solvedAt && r.solvedAt.getTime() >= weekAgo) {
        solvedThisWeek += 1;
      }
    }
    const trackedCount = records.length;
    byStatus.NOT_STARTED = Math.max(0, total - trackedCount + (byStatus.NOT_STARTED ?? 0));

    return {
      ok: true,
      data: {
        total,
        byStatus,
        solvedThisWeek,
        completionRate: total > 0 ? Math.round(((byStatus.SOLVED + byStatus.REVIEWED) / total) * 100) : 0,
      },
    };
  });

  app.get('/problems', async (request) => {
    const query = request.query as {
      topic?: string;
      difficulty?: string;
      status?: string;
      search?: string;
      includeArchived?: string;
    };

    const where: Prisma.ProblemWhereInput = {
      isArchived: query.includeArchived === 'true' ? undefined : false,
    };
    if (query.topic && query.topic !== 'ALL') {
      where.topic = { equals: query.topic, mode: 'insensitive' };
    }
    if (query.difficulty && query.difficulty !== 'ALL') {
      where.difficulty = query.difficulty as Prisma.EnumProblemDifficultyFilter;
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { statement: { contains: s, mode: 'insensitive' } },
        { topic: { contains: s, mode: 'insensitive' } },
        { problemNumber: { contains: s, mode: 'insensitive' } },
      ];
    }

    const [problems, sets, topicsRaw] = await Promise.all([
      prisma.problem.findMany({
        where,
        include: {
          problemSet: { select: { id: true, title: true, weekLabel: true, sourceSheetUrl: true } },
          // Strictly scope personal progress to the authenticated user!
          progressRecords: request.user
            ? { where: { userId: request.user.id }, take: 1 }
            : false,
          _count: { select: { helpRequests: { where: { isResolved: false } } } },
        },
        orderBy: [{ deadlineAt: 'asc' }, { sourceRowNumber: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.problemSet.findMany({ where: { isArchived: false }, orderBy: { createdAt: 'desc' } }),
      prisma.problem.findMany({
        where: { isArchived: false, topic: { not: null } },
        select: { topic: true },
        distinct: ['topic'],
      }),
    ]);

    const mapped = problems
      .map((p) => {
        const myProgress =
          request.user && Array.isArray(p.progressRecords) && p.progressRecords[0]
            ? p.progressRecords[0]
            : null;
        return {
          id: p.id,
          problemSetId: p.problemSetId,
          problemSet: p.problemSet,
          problemNumber: p.problemNumber,
          title: p.title,
          statement: p.statement,
          description: p.description,
          topic: p.topic,
          difficulty: p.difficulty,
          assignedAt: p.assignedAt?.toISOString() ?? null,
          deadlineAt: p.deadlineAt?.toISOString() ?? null,
          references: p.references,
          externalUrl: p.externalUrl,
          extraColumns: p.extraColumns,
          sourceRowNumber: p.sourceRowNumber,
          sourceSheetName: p.sourceSheetName,
          isArchived: p.isArchived,
          openHelpCount: p._count.helpRequests,
          myProgress: myProgress
            ? {
                status: myProgress.status,
                notes: myProgress.notes,
                solutionUrl: myProgress.solutionUrl,
                leetcodeUrl: myProgress.leetcodeUrl,
                verificationStatus: myProgress.verificationStatus,
                solvedAt: myProgress.solvedAt?.toISOString() ?? null,
                updatedAt: myProgress.updatedAt.toISOString(),
              }
            : {
                status: 'NOT_STARTED',
                notes: null,
                solutionUrl: null,
                leetcodeUrl: null,
                verificationStatus: 'SELF_REPORTED',
                solvedAt: null,
                updatedAt: null,
              },
        };
      })
      .filter((p) => {
        if (!query.status || query.status === 'ALL') return true;
        return p.myProgress.status === query.status;
      });

    return {
      ok: true,
      data: {
        problems: mapped,
        sets,
        topics: topicsRaw.map((t) => t.topic).filter(Boolean),
      },
    };
  });

  app.get('/problems/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const problem = await prisma.problem.findUnique({
      where: { id },
      include: {
        problemSet: true,
        progressRecords: request.user ? { where: { userId: request.user.id }, take: 1 } : false,
        helpRequests: {
          include: {
            user: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!problem) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem not found.' },
      });
    }

    const myProgress =
      request.user && Array.isArray(problem.progressRecords) && problem.progressRecords[0]
        ? problem.progressRecords[0]
        : null;

    return {
      ok: true,
      data: {
        problem: {
          id: problem.id,
          problemSet: problem.problemSet,
          problemNumber: problem.problemNumber,
          title: problem.title,
          statement: problem.statement,
          description: problem.description,
          topic: problem.topic,
          difficulty: problem.difficulty,
          assignedAt: problem.assignedAt?.toISOString() ?? null,
          deadlineAt: problem.deadlineAt?.toISOString() ?? null,
          references: problem.references,
          externalUrl: problem.externalUrl,
          extraColumns: problem.extraColumns,
          sourceRowNumber: problem.sourceRowNumber,
          sourceSheetName: problem.sourceSheetName,
          isArchived: problem.isArchived,
          myProgress: myProgress ?? {
            status: 'NOT_STARTED',
            notes: null,
            solutionUrl: null,
            solvedAt: null,
          },
          helpRequests: problem.helpRequests,
        },
      },
    };
  });

  app.put('/problems/:id/progress', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = updateProblemProgressSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid progress payload.', details: parsed.error.flatten() },
      });
    }

    const problem = await prisma.problem.findUnique({ where: { id } });
    if (!problem) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem not found.' },
      });
    }

    const userId = request.user!.id;
    const isSolved = parsed.data.status === 'SOLVED' || parsed.data.status === 'REVIEWED';
    const hasEvidence = Boolean(parsed.data.solutionUrl);
    const verificationStatus = hasEvidence ? 'EVIDENCE_LINKED' : 'SELF_REPORTED';

    const progress = await prisma.problemProgress.upsert({
      where: { problemId_userId: { problemId: id, userId } },
      update: {
        status: parsed.data.status,
        notes: parsed.data.notes === undefined ? undefined : parsed.data.notes,
        solutionUrl: parsed.data.solutionUrl === undefined ? undefined : parsed.data.solutionUrl,
        leetcodeUrl: parsed.data.leetcodeUrl === undefined ? undefined : parsed.data.leetcodeUrl,
        ...(parsed.data.solutionUrl !== undefined || isSolved
          ? { verificationStatus }
          : {}),
        solvedAt: isSolved ? new Date() : null,
      },
      create: {
        problemId: id,
        userId,
        status: parsed.data.status,
        notes: parsed.data.notes ?? null,
        solutionUrl: parsed.data.solutionUrl ?? null,
        leetcodeUrl: parsed.data.leetcodeUrl ?? problem.externalUrl ?? null,
        verificationStatus,
        solvedAt: isSolved ? new Date() : null,
      },
    });

    if (isSolved) {
      await unlockAchievement(prisma, userId, 'FIRST_SOLVE');
      const totalSolved = await prisma.problemProgress.count({
        where: { userId, status: { in: ['SOLVED', 'REVIEWED'] } },
      });
      if (totalSolved >= 5) {
        await unlockAchievement(prisma, userId, 'FIVE_SOLVED');
      }
    }

    return { ok: true, data: { progress } };
  });

  app.post('/problems/:id/help', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = createHelpRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Please enter a helpful question.', details: parsed.error.flatten() },
      });
    }

    const problem = await prisma.problem.findUnique({ where: { id } });
    if (!problem) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Problem not found.' },
      });
    }

    const helpRequest = await prisma.problemHelpRequest.create({
      data: {
        problemId: id,
        userId: request.user!.id,
        message: parsed.data.message,
      },
      include: {
        user: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
      },
    });

    await unlockAchievement(prisma, request.user!.id, 'TEAM_PLAYER');

    return reply.status(201).send({ ok: true, data: { helpRequest } });
  });

  app.patch('/problems/help/:helpId/resolve', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { helpId } = request.params as { helpId: string };
    const help = await prisma.problemHelpRequest.findUnique({ where: { id: helpId } });
    if (!help) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Help request not found.' },
      });
    }

    const isPrivileged = request.user!.role === 'ADMIN' || request.user!.role === 'MODERATOR';
    if (help.userId !== request.user!.id && !isPrivileged) {
      return reply.status(403).send({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Only the author or a moderator can resolve this help request.' },
      });
    }

    const updated = await prisma.problemHelpRequest.update({
      where: { id: helpId },
      data: { isResolved: true, resolvedAt: new Date() },
    });

    return { ok: true, data: { helpRequest: updated } };
  });
}
