import type { FastifyInstance } from 'fastify';
import type { PrismaClient, ContentVisibility } from '@prisma/client';
import {
  createArtifactSchema,
  createCalendarEventSchema,
  pushSubscriptionSchema,
  updateCalendarEventSchema,
} from '@cloudhub/validation';
import { slugifyCourse } from '@cloudhub/shared';
import { getEnv, getVapidStatus } from '../config/index.js';
import { requireAuth, requireRole } from '../lib/auth.js';
import { NotificationService } from '../lib/notifications.js';

export async function registerPlanningRoutes(app: FastifyInstance, prisma: PrismaClient) {
  // ===========================================================================
  // Unified Calendar Events (Official / Shared Cohort / Private Personal)
  // ===========================================================================
  app.get('/events', async (request) => {
    const query = request.query as { includePersonal?: string; includeCohort?: string };
    const showCohort = query.includeCohort !== 'false';
    const showPersonal = query.includePersonal !== 'false' && Boolean(request.user);

    const orClauses: Array<Record<string, unknown>> = [{ visibility: 'OFFICIAL' }];
    if (showCohort) {
      orClauses.push({ visibility: 'COHORT' });
    }
    if (showPersonal && request.user) {
      orClauses.push({ visibility: 'PERSONAL', ownerId: request.user.id });
    }

    const events = await prisma.calendarEvent.findMany({
      where: { OR: orClauses },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });

    return { ok: true, data: { events } };
  });

  app.post('/events', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createCalendarEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid event.' },
      });
    }

    const isStaff = request.user!.role === 'ADMIN' || request.user!.role === 'MODERATOR';
    const visibility: ContentVisibility =
      parsed.data.visibility === 'OFFICIAL' && !isStaff
        ? 'COHORT'
        : parsed.data.visibility;

    const event = await prisma.calendarEvent.create({
      data: {
        ...parsed.data,
        visibility,
        ownerId: request.user!.id,
        ownerName: request.user!.nickname,
      },
    });

    return reply.status(201).send({ ok: true, data: { event } });
  });

  app.patch('/events/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.calendarEvent.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Event not found.' } });
    }

    const isStaff = request.user!.role === 'ADMIN' || request.user!.role === 'MODERATOR';
    if (existing.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to edit this event.' } });
    }

    const parsed = updateCalendarEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid update payload.' } });
    }

    const updated = await prisma.calendarEvent.update({ where: { id }, data: parsed.data });
    return { ok: true, data: { event: updated } };
  });

  app.delete('/events/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.calendarEvent.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Event not found.' } });
    }

    const isStaff = request.user!.role === 'ADMIN' || request.user!.role === 'MODERATOR';
    if (existing.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to delete this event.' } });
    }

    await prisma.calendarEvent.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });

  // ===========================================================================
  // Course Spaces (Dynamically Derived from Real Schedule + Artifacts)
  // ===========================================================================
  app.get('/courses', async (request) => {
    const [currentSchedule, artifacts, courseImages] = await Promise.all([
      prisma.scheduleVersion.findFirst({
        where: { isCurrent: true },
        include: { events: { orderBy: [{ eventDate: 'asc' }, { startTime: 'asc' }] } },
        orderBy: { versionNumber: 'desc' },
      }),
      prisma.courseArtifact.findMany({
        where: {
          OR: [
            { visibility: 'COHORT' },
            ...(request.user ? [{ visibility: 'PERSONAL' as const, ownerId: request.user.id }] : []),
          ],
        },
        select: { courseName: true },
      }),
      prisma.storageAsset.findMany({
        where: { category: 'COURSE_IMAGE', status: 'VERIFIED', courseSlug: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { courseSlug: true, secureUrl: true },
      }),
    ]);

    const imageBySlug = new Map<string, string>();
    for (const img of courseImages) {
      if (img.courseSlug && img.secureUrl && !imageBySlug.has(img.courseSlug)) {
        imageBySlug.set(img.courseSlug, img.secureUrl);
      }
    }

    const map = new Map<string, { name: string; slug: string; sessionCount: number; artifactCount: number; nextDate: string | null; customImageUrl?: string | null }>();
    const todayIso = new Date().toISOString().slice(0, 10);

    for (const ev of currentSchedule?.events ?? []) {
      const slug = slugifyCourse(ev.title);
      if (!slug) continue;
      const entry = map.get(slug) ?? {
        name: ev.title,
        slug,
        sessionCount: 0,
        artifactCount: 0,
        nextDate: null,
        customImageUrl: imageBySlug.get(slug) ?? null,
      };
      entry.sessionCount += 1;
      if (ev.eventDate && ev.eventDate >= todayIso && (!entry.nextDate || ev.eventDate < entry.nextDate)) {
        entry.nextDate = ev.eventDate;
      }
      map.set(slug, entry);
    }

    for (const a of artifacts) {
      const slug = slugifyCourse(a.courseName);
      if (!slug) continue;
      const entry = map.get(slug) ?? {
        name: a.courseName,
        slug,
        sessionCount: 0,
        artifactCount: 0,
        nextDate: null,
        customImageUrl: imageBySlug.get(slug) ?? null,
      };
      entry.artifactCount += 1;
      map.set(slug, entry);
    }

    const courses = Array.from(map.values()).sort((a, b) => b.sessionCount - a.sessionCount || a.name.localeCompare(b.name));
    return { ok: true, data: { courses } };
  });

  app.get('/courses/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const [currentSchedule, artifacts, tasks, courseImage] = await Promise.all([
      prisma.scheduleVersion.findFirst({
        where: { isCurrent: true },
        include: { events: { orderBy: [{ eventDate: 'asc' }, { startTime: 'asc' }] } },
        orderBy: { versionNumber: 'desc' },
      }),
      prisma.courseArtifact.findMany({
        where: {
          OR: [
            { visibility: 'COHORT' },
            ...(request.user ? [{ visibility: 'PERSONAL' as const, ownerId: request.user.id }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.task.findMany({
        where: {
          OR: [
            { visibility: 'COHORT' },
            ...(request.user ? [{ visibility: 'PERSONAL' as const, ownerId: request.user.id }] : []),
          ],
        },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.storageAsset.findFirst({
        where: { category: 'COURSE_IMAGE', status: 'VERIFIED', courseSlug: slug },
        orderBy: { createdAt: 'desc' },
        select: { id: true, secureUrl: true },
      }),
    ]);

    const sessions = (currentSchedule?.events ?? []).filter((e) => slugifyCourse(e.title) === slug);
    const courseArtifacts = artifacts.filter((a) => slugifyCourse(a.courseName) === slug);
    const courseTasks = tasks.filter((t) => t.courseName && slugifyCourse(t.courseName) === slug);

    const name = sessions[0]?.title ?? courseArtifacts[0]?.courseName ?? courseTasks[0]?.courseName;
    if (!name) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Course not found.' } });
    }

    return {
      ok: true,
      data: {
        course: {
          name,
          slug,
          customImageUrl: courseImage?.secureUrl ?? null,
          customImageAssetId: courseImage?.id ?? null,
          sessions,
          artifacts: courseArtifacts,
          tasks: courseTasks,
        },
      },
    };
  });

  app.post('/artifacts', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createArtifactSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid artifact.' },
      });
    }

    const artifact = await prisma.courseArtifact.create({
      data: {
        ...parsed.data,
        ownerId: request.user!.id,
        ownerName: request.user!.nickname,
      },
    });
    return reply.status(201).send({ ok: true, data: { artifact } });
  });

  app.delete('/artifacts/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.courseArtifact.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Artifact not found.' } });
    }
    const isStaff = request.user!.role === 'ADMIN' || request.user!.role === 'MODERATOR';
    if (existing.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to delete this artifact.' } });
    }
    await prisma.courseArtifact.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });

  // ===========================================================================
  // Web Push Notification Subscriptions (honest VAPID status!)
  // ===========================================================================
  app.get('/push/status', async (request) => {
    const vapid = getVapidStatus(getEnv());
    const [subscribedCount, pendingJobs] = request.user
      ? await Promise.all([
          prisma.pushSubscription.count({ where: { userId: request.user.id } }),
          prisma.pushDeliveryJob.count({
            where: { userId: request.user.id, status: { in: ['QUEUED', 'PROCESSING'] } },
          }),
        ])
      : [0, 0];
    return {
      ok: true,
      data: {
        vapidConfigured: vapid.configured,
        publicKey: vapid.publicKey,
        reason: vapid.reason,
        subscribedDevices: subscribedCount,
        pendingJobs,
      },
    };
  });

  app.post('/push/subscribe', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = pushSubscriptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid push subscription.' },
      });
    }

    const sub = await prisma.pushSubscription.upsert({
      where: { endpoint: parsed.data.endpoint },
      update: {
        userId: request.user!.id,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent: (request.headers['user-agent'] ?? '').slice(0, 240) || null,
      },
      create: {
        userId: request.user!.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent: (request.headers['user-agent'] ?? '').slice(0, 240) || null,
      },
    });
    return reply.status(201).send({ ok: true, data: { subscriptionId: sub.id } });
  });

  const handleUnsubscribe = async (request: Parameters<typeof requireAuth>[0], reply: Parameters<typeof requireAuth>[1]) => {
    if (!requireAuth(request, reply)) return;
    const body = request.body as { endpoint?: string } | undefined;
    if (body?.endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { userId: request.user!.id, endpoint: body.endpoint },
      });
    } else {
      await prisma.pushSubscription.deleteMany({ where: { userId: request.user!.id } });
    }
    return { ok: true, data: { unsubscribed: true } };
  };

  app.delete('/push/subscribe', handleUnsubscribe);
  app.delete('/push/unsubscribe', handleUnsubscribe);

  // Admin-only real test push delivery (reports actual send/fail/expired counts)
  app.post('/push/test', async (request, reply) => {
    if (!requireRole(request, reply, ['ADMIN', 'SUPERVISOR'])) return;
    const vapid = getVapidStatus(getEnv());
    if (!vapid.configured) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VAPID_NOT_CONFIGURED',
          message: vapid.reason || 'VAPID keys are not configured on the server.',
        },
      });
    }

    const subCount = await prisma.pushSubscription.count({
      where: { userId: request.user!.id },
    });
    if (subCount === 0) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'NO_SUBSCRIPTIONS',
          message: 'No push subscription registered for your account on this browser yet.',
        },
      });
    }

    const notifications = new NotificationService(prisma);
    const dispatchResult = await notifications.dispatch({
      userIds: [request.user!.id],
      type: 'ANNOUNCEMENT',
      title: 'CloudHub Test Push',
      body: `Push delivery verified for ${request.user!.nickname} at ${new Date().toLocaleTimeString('en-US', { timeZone: 'Africa/Cairo' })}.`,
      link: '/notifications',
    });

    const delivery = await notifications.processPendingDeliveries({ limit: 25 });
    return {
      ok: true,
      data: {
        subscribedDevices: subCount,
        ...dispatchResult,
        delivery,
      },
    };
  });
}
