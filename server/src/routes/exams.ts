import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createExamSchema, createReminderSchema } from '@cloudhub/validation';
import { requireAuth, requireRole } from '../lib/auth.js';

export async function registerExamRoutes(app: FastifyInstance, prisma: PrismaClient) {
  app.get('/exams', async (request) => {
    const exams = await prisma.exam.findMany({
      include: {
        reminders: request.user ? { where: { userId: request.user.id }, take: 1 } : false,
      },
      orderBy: { startsAt: 'asc' },
    });

    return {
      ok: true,
      data: {
        exams: exams.map((e) => ({
          ...e,
          hasReminder: Boolean(request.user && Array.isArray(e.reminders) && e.reminders.length > 0),
        })),
      },
    };
  });

  app.post('/exams', async (request, reply) => {
    if (!requireRole(request, reply, ['MODERATOR', 'ADMIN'])) return;
    const parsed = createExamSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid exam details.', details: parsed.error.flatten() },
      });
    }

    const exam = await prisma.exam.create({
      data: {
        title: parsed.data.title,
        subject: parsed.data.subject,
        examType: parsed.data.examType,
        description: parsed.data.description ?? null,
        startsAt: new Date(parsed.data.startsAt),
        endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
        location: parsed.data.location ?? null,
        syllabus: parsed.data.syllabus ?? null,
        relatedResourceIds: parsed.data.relatedResourceIds,
        createdById: request.user!.id,
      },
    });

    return reply.status(201).send({ ok: true, data: { exam } });
  });

  app.get('/exams/reminders', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const reminders = await prisma.personalReminder.findMany({
      where: { userId: request.user!.id },
      include: { exam: true, problem: true },
      orderBy: { remindAt: 'asc' },
    });
    return { ok: true, data: { reminders } };
  });

  app.post('/exams/:id/reminders', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const parsed = createReminderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder time.', details: parsed.error.flatten() },
      });
    }

    const exam = await prisma.exam.findUnique({ where: { id } });
    if (!exam) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Exam not found.' },
      });
    }

    const reminder = await prisma.personalReminder.create({
      data: {
        userId: request.user!.id,
        examId: exam.id,
        title: parsed.data.title ?? `Reminder: ${exam.title}`,
        remindAt: new Date(parsed.data.remindAt),
      },
    });

    return reply.status(201).send({ ok: true, data: { reminder } });
  });
}
