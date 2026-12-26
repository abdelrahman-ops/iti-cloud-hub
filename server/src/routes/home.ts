import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { DAYS_OF_WEEK } from '@cloudhub/shared';

function getTodayName(timezone = 'Africa/Cairo'): string {
  try {
    const day = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: timezone,
    }).format(new Date());
    return DAYS_OF_WEEK.includes(day as (typeof DAYS_OF_WEEK)[number]) ? day : 'Sunday';
  } catch {
    return DAYS_OF_WEEK[new Date().getDay()] ?? 'Sunday';
  }
}

function getCurrentHHMM(timezone = 'Africa/Cairo'): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone,
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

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

export async function registerHomeRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/home', async (request) => {
    const todayName = getTodayName();
    const todayIso = getTodayIso();
    const nowTime = getCurrentHHMM();

    const [
      currentSchedule,
      upcomingExams,
      recentAnnouncements,
      latestResources,
      totalProblems,
      integrations,
      latestDiffs,
    ] = await Promise.all([
      prisma.scheduleVersion.findFirst({
        where: { isCurrent: true },
        include: {
          events: { orderBy: [{ eventDate: 'asc' }, { startTime: 'asc' }] },
        },
        orderBy: { versionNumber: 'desc' },
      }),
      prisma.exam.findMany({
        where: { startsAt: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000) } },
        orderBy: { startsAt: 'asc' },
        take: 4,
      }),
      prisma.announcement.findMany({
        include: {
          author: { select: { id: true, nickname: true, avatar: true, title: true, role: true } },
        },
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
        take: 4,
      }),
      prisma.resource.findMany({
        where: { isMissing: false },
        orderBy: [{ driveModifiedAt: 'desc' }, { createdAt: 'desc' }],
        take: 4,
      }),
      prisma.problem.count({ where: { isArchived: false } }),
      prisma.externalIntegration.findMany({
        select: {
          key: true,
          type: true,
          name: true,
          lastSyncAt: true,
          lastSuccessAt: true,
          lastStatus: true,
        },
      }),
      prisma.scheduleDiff.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    const allEvents = currentSchedule?.events ?? [];
    const todayEvents = allEvents.filter((e) =>
      e.eventDate ? e.eventDate === todayIso : e.dayOfWeek === todayName,
    );

    let nextClass =
      todayEvents.find((e) => !e.isCancelled && e.endTime >= nowTime) ?? null;

    if (!nextClass && allEvents.length > 0) {
      nextClass =
        allEvents.find(
          (e) => !e.isCancelled && e.eventDate && e.eventDate > todayIso,
        ) ?? null;
    }

    let personalProgress = null;
    if (request.user) {
      const grouped = await prisma.problemProgress.groupBy({
        by: ['status'],
        where: { userId: request.user.id, problem: { isArchived: false } },
        _count: { _all: true },
      });
      const counts = { solved: 0, inProgress: 0, needHelp: 0, reviewed: 0 };
      for (const g of grouped) {
        if (g.status === 'SOLVED') counts.solved = g._count._all;
        if (g.status === 'IN_PROGRESS') counts.inProgress = g._count._all;
        if (g.status === 'NEED_HELP') counts.needHelp = g._count._all;
        if (g.status === 'REVIEWED') counts.reviewed = g._count._all;
      }
      personalProgress = {
        totalProblems,
        ...counts,
        completedTotal: counts.solved + counts.reviewed,
      };
    }

    return {
      ok: true,
      data: {
        todayName,
        scheduleVersion: currentSchedule
          ? {
              id: currentSchedule.id,
              versionNumber: currentSchedule.versionNumber,
              weekLabel: currentSchedule.weekLabel,
              createdAt: currentSchedule.createdAt.toISOString(),
            }
          : null,
        todayEvents,
        nextClass,
        upcomingExams,
        recentAnnouncements,
        latestResources,
        totalProblems,
        personalProgress,
        integrations,
        digest: {
          recentScheduleDiffs: latestDiffs,
          recentAnnouncementsCount: recentAnnouncements.length,
          recentResourcesCount: latestResources.length,
        },
      },
    };
  });
}
