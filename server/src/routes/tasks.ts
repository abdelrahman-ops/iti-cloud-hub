import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient, type AttachmentKind } from '@prisma/client';
import { z } from 'zod';
import { slugifyTitle, type DeliveryConfigItem, type SubmissionEntryItem } from '@cloudhub/shared';
import {
  deliveryConfigItemSchema,
  optionalSafeUrlSchema,
  reviewSubmissionSchema,
  safeUrlSchema,
  shareConfigSchema,
  submitTaskSchema,
  taskRequirementSchema,
} from '@cloudhub/validation';
import { canManageTaskRecord, isStaffRole, requireAuth } from '../lib/auth.js';
import { CloudinaryStorageService } from '../lib/cloudinaryStorage.js';
import { NotificationService } from '../lib/notifications.js';

const taskStatusEnum = z.enum([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'COMPLETED',
  'CANCELLED',
]);

const taskTypeEnum = z.enum([
  'ASSIGNMENT',
  'LAB',
  'PRACTICAL',
  'PROJECT',
  'RESEARCH',
  'EXAM_PREP',
  'READING',
  'PRESENTATION',
  'PERSONAL',
  'OTHER',
]);

const taskCreateBodySchema = z.object({
  title: z.string().trim().min(2).max(180),
  summary: z.string().trim().max(500).optional().nullable(),
  description: z.string().trim().max(12000).optional().nullable(),
  instructions: z.string().trim().max(20000).optional().nullable(),
  taskType: taskTypeEnum.default('ASSIGNMENT'),
  courseName: z.string().trim().max(120).optional().nullable(),
  topic: z.string().trim().max(120).optional().nullable(),
  visibility: z.enum(['COHORT', 'PERSONAL']).default('PERSONAL'),
  groupId: z.string().trim().optional().nullable(),
  projectId: z.string().trim().optional().nullable(),
  projectTeamId: z.string().trim().optional().nullable(),
  completionCriteria: z.string().trim().max(2000).optional().nullable(),
  startDate: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  timezone: z.string().trim().min(2).max(64).default('Africa/Cairo'),
  estimatedMinutes: z.coerce.number().int().min(1).max(10000).optional().nullable(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  status: taskStatusEnum.default('TODO'),
  assignmentMode: z.enum(['INDIVIDUAL', 'TEAM']).default('INDIVIDUAL'),
  allowResubmission: z.boolean().default(true),
  isDraft: z.boolean().default(false),
  isPublicShared: z.boolean().default(false),
  linkedUrl: optionalSafeUrlSchema,
  tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
  assigneeIds: z.array(z.string().trim()).max(30).default([]),
  checklist: z
    .array(z.object({ text: z.string().trim().min(1).max(200), done: z.boolean() }))
    .max(40)
    .default([]),
  requirements: z.array(taskRequirementSchema).max(30).default([]),
  deliveryConfig: z.array(deliveryConfigItemSchema).max(20).default([]),
});

const taskUpdateBodySchema = taskCreateBodySchema.partial();

const linkAttachmentSchema = z.object({
  title: z.string().trim().min(2).max(180),
  url: safeUrlSchema,
  kind: z.enum(['DRIVE_LINK', 'GITHUB_LINK', 'YOUTUBE_LINK', 'EXTERNAL_LINK']).default('EXTERNAL_LINK'),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(600).optional().nullable(),
  courseName: z.string().trim().max(120).optional().nullable(),
  memberIds: z.array(z.string().trim()).max(30).default([]),
});

function parseDateOpt(raw: string | null | undefined, endOfDay = false): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T${endOfDay ? '23:59:00' : '09:00:00'}Z`);
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function canViewTask(
  task: { visibility: string; ownerId: string; assigneeIds: unknown },
  user: { id: string; role: string } | null,
): boolean {
  if (task.visibility === 'COHORT' || task.visibility === 'OFFICIAL') return true;
  if (!user) return false;
  if (isStaffRole(user.role)) return true;
  if (task.ownerId === user.id) return true;
  const assignees = Array.isArray(task.assigneeIds) ? (task.assigneeIds as string[]) : [];
  return assignees.includes(user.id);
}

function detectLinkKind(url: string, fallback: AttachmentKind): AttachmentKind {
  const lower = url.toLowerCase();
  if (lower.includes('drive.google.com') || lower.includes('docs.google.com')) return 'DRIVE_LINK';
  if (lower.includes('github.com')) return 'GITHUB_LINK';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'YOUTUBE_LINK';
  return fallback;
}

async function generateUniqueTaskSlug(prisma: PrismaClient, title: string): Promise<string> {
  const base = slugifyTitle(title);
  let candidate = base;
  for (let i = 0; i < 6; i += 1) {
    const existing = await prisma.task.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    candidate = `${base}-${randomBytes(2).toString('hex')}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

function validateSubmissionEntries(
  config: DeliveryConfigItem[],
  entries: SubmissionEntryItem[],
): string | null {
  const byReq = new Map<string, SubmissionEntryItem>();
  for (const e of entries) {
    byReq.set(e.requirementId, e);
  }

  for (const req of config) {
    const entry = byReq.get(req.id);
    if (!req.required) {
      if (!entry) continue;
    } else if (!entry) {
      return `Missing required deliverable: ${req.label}.`;
    }

    if (req.method === 'GITHUB_REPO') {
      const url = entry?.url?.trim() || '';
      if (req.required && !url) return `GitHub repository URL is required for "${req.label}".`;
      if (url && !/^https:\/\/(www\.)?github\.com\/[^/]+\/[^/]+/i.test(url)) {
        return `"${req.label}" must be a valid GitHub repository URL (https://github.com/owner/repo).`;
      }
    } else if (req.method === 'GOOGLE_DRIVE') {
      const url = entry?.url?.trim() || '';
      if (req.required && !url) return `Google Drive link is required for "${req.label}".`;
      if (url && !/^https:\/\/(drive|docs)\.google\.com\//i.test(url)) {
        return `"${req.label}" must be a valid Google Drive or Docs URL.`;
      }
    } else if (req.method === 'EXTERNAL_FORM') {
      const url = entry?.url?.trim() || '';
      if (req.required && !url) return `URL is required for "${req.label}".`;
    } else if (req.method === 'TEXT_OR_URL') {
      const hasContent = Boolean(entry?.url?.trim() || entry?.textValue?.trim());
      if (req.required && !hasContent) return `Text or URL is required for "${req.label}".`;
    } else if (req.method === 'FILE_UPLOAD') {
      const count = entry?.assetIds?.length ?? 0;
      if (req.required && count === 0) return `Please upload at least one file for "${req.label}".`;
    } else if (req.method === 'IN_PERSON') {
      if (req.required && !entry?.confirmedInPerson) {
        return `Please confirm in-person demonstration readiness for "${req.label}".`;
      }
    }
  }
  return null;
}

export async function registerTaskRoutes(app: FastifyInstance, prisma: PrismaClient) {
  const storage = new CloudinaryStorageService(prisma);
  const notifications = new NotificationService(prisma);
  // List tasks with filters & attachments count
  app.get('/tasks', async (request) => {
    const query = request.query as {
      status?: string;
      priority?: string;
      courseName?: string;
      taskType?: string;
      groupId?: string;
      projectId?: string;
      projectTeamId?: string;
      visibility?: string;
      search?: string;
    };

    const orClauses: Array<Record<string, unknown>> = [{ visibility: 'COHORT' }];
    if (request.user) {
      orClauses.push({ visibility: 'PERSONAL', ownerId: request.user.id });
      if (isStaffRole(request.user.role)) {
        orClauses.push({ visibility: 'PERSONAL' });
      }
    }

    const where: Record<string, unknown> = { OR: orClauses };
    if (query.status && query.status !== 'ALL') where.status = query.status;
    if (query.priority && query.priority !== 'ALL') where.priority = query.priority;
    if (query.courseName && query.courseName !== 'ALL') where.courseName = query.courseName;
    if (query.taskType && query.taskType !== 'ALL') where.taskType = query.taskType;
    if (query.groupId && query.groupId !== 'ALL') where.groupId = query.groupId;
    if (query.projectId && query.projectId !== 'ALL') where.projectId = query.projectId;
    if (query.projectTeamId && query.projectTeamId !== 'ALL') where.projectTeamId = query.projectTeamId;
    if (query.visibility && query.visibility !== 'ALL') where.visibility = query.visibility;
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.AND = [
        {
          OR: [
            { title: { contains: s, mode: 'insensitive' } },
            { description: { contains: s, mode: 'insensitive' } },
            { courseName: { contains: s, mode: 'insensitive' } },
            { topic: { contains: s, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const tasks = await prisma.task.findMany({
      where: where as never,
      include: {
        group: { select: { id: true, name: true } },
        project: { select: { id: true, title: true, courseName: true } },
        projectTeam: { select: { id: true, name: true, code: true } },
        attachments: {
          select: {
            id: true,
            kind: true,
            title: true,
            filename: true,
            mimeType: true,
            sizeBytes: true,
            externalUrl: true,
            uploaderName: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: { select: { comments: true } },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    return { ok: true, data: { tasks } };
  });

  app.get('/tasks/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const task = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: {
        group: true,
        project: {
          select: {
            id: true,
            slug: true,
            title: true,
            courseName: true,
            dueDate: true,
            instructions: true,
            resources: true,
            timezone: true,
          },
        },
        projectTeam: {
          include: {
            leader: true,
            members: { include: { member: true } },
          },
        },
        attachments: { orderBy: { createdAt: 'desc' } },
        comments: { orderBy: { createdAt: 'asc' } },
        activities: { orderBy: { createdAt: 'desc' }, take: 40 },
      },
    });
    if (!task) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    if (task.isDraft) {
      const canManage = request.user
        ? await canManageTaskRecord(prisma, request.user, task)
        : false;
      if (!canManage) {
        return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'This draft task is not published yet.' } });
      }
    }
    if (!canViewTask(task, request.user)) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'This task is private.' } });
    }
    const canManage = request.user
      ? await canManageTaskRecord(prisma, request.user, task)
      : false;
    return { ok: true, data: { task, canManage } };
  });

  app.post('/tasks', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = taskCreateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid task.' },
      });
    }

    const startDate = parseDateOpt(parsed.data.startDate, false) ?? null;
    const dueDate = parseDateOpt(parsed.data.dueDate, true) ?? null;

    if (startDate && dueDate && dueDate.getTime() < startDate.getTime()) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'INVALID_DATES', message: 'Due date must be on or after the start date.' },
      });
    }

    const slug = await generateUniqueTaskSlug(prisma, parsed.data.title);
    const shareToken = parsed.data.isPublicShared ? randomBytes(12).toString('hex') : null;

    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          slug,
          ownerId: request.user!.id,
          ownerName: request.user!.nickname,
          visibility: parsed.data.projectId ? 'COHORT' : parsed.data.visibility,
          groupId: parsed.data.groupId || null,
          projectId: parsed.data.projectId || null,
          projectTeamId: parsed.data.projectTeamId || null,
          title: parsed.data.title,
          summary: parsed.data.summary ?? null,
          description: parsed.data.description ?? null,
          instructions: parsed.data.instructions ?? null,
          completionCriteria: parsed.data.completionCriteria ?? null,
          taskType: parsed.data.projectId ? 'PROJECT' : parsed.data.taskType,
          courseName: parsed.data.courseName ?? null,
          topic: parsed.data.topic ?? null,
          startDate,
          dueDate,
          timezone: parsed.data.timezone ?? 'Africa/Cairo',
          estimatedMinutes: parsed.data.estimatedMinutes ?? null,
          priority: parsed.data.priority,
          status: parsed.data.status,
          assignmentMode: parsed.data.assignmentMode,
          allowResubmission: parsed.data.allowResubmission,
          isDraft: parsed.data.isDraft,
          isPublicShared: parsed.data.isDraft ? false : parsed.data.isPublicShared,
          shareToken: parsed.data.isDraft ? null : shareToken,
          sharedAt: parsed.data.isPublicShared && !parsed.data.isDraft ? new Date() : null,
          linkedUrl: parsed.data.linkedUrl ?? null,
          tags: parsed.data.tags,
          assigneeIds: parsed.data.assigneeIds,
          checklist: parsed.data.checklist,
          requirements: parsed.data.requirements as Prisma.InputJsonValue,
          deliveryConfig: parsed.data.deliveryConfig as Prisma.InputJsonValue,
        },
        include: {
          group: true,
          project: { select: { id: true, slug: true, title: true, courseName: true } },
          projectTeam: { select: { id: true, name: true, code: true } },
          attachments: true,
          comments: true,
          activities: true,
        },
      });

      await tx.taskActivity.create({
        data: {
          taskId: created.id,
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          eventType: 'TASK_CREATED',
          summary: `${request.user!.nickname} created "${created.title}"`,
        },
      });

      return created;
    });

    return reply.status(201).send({ ok: true, data: { task } });
  });

  app.patch('/tasks/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }

    const parsed = taskUpdateBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid task update.' },
      });
    }

    const canManage = await canManageTaskRecord(prisma, request.user!, existing);
    const bodyKeys = Object.keys(parsed.data);
    const isStatusOrChecklistOnly =
      existing.visibility === 'COHORT' &&
      bodyKeys.every((k) => k === 'status' || k === 'checklist');

    if (!canManage && !isStatusOrChecklistOnly) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to edit this task.' } });
    }

    const startDate = parseDateOpt(parsed.data.startDate, false);
    const dueDate = parseDateOpt(parsed.data.dueDate, true);

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.task.update({
        where: { id: existing.id },
        data: {
          ...parsed.data,
          startDate,
          dueDate,
          groupId: parsed.data.groupId === '' ? null : parsed.data.groupId,
          projectId: parsed.data.projectId === '' ? null : parsed.data.projectId,
          projectTeamId: parsed.data.projectTeamId === '' ? null : parsed.data.projectTeamId,
          requirements:
            parsed.data.requirements !== undefined
              ? (parsed.data.requirements as Prisma.InputJsonValue)
              : undefined,
          deliveryConfig:
            parsed.data.deliveryConfig !== undefined
              ? (parsed.data.deliveryConfig as Prisma.InputJsonValue)
              : undefined,
        },
        include: {
          group: true,
          project: { select: { id: true, slug: true, title: true, courseName: true } },
          projectTeam: { select: { id: true, name: true, code: true } },
          attachments: true,
          comments: true,
          activities: { orderBy: { createdAt: 'desc' }, take: 40 },
        },
      });

      if (
        parsed.data.instructions !== undefined &&
        parsed.data.instructions !== existing.instructions
      ) {
        await tx.taskActivity.create({
          data: {
            taskId: existing.id,
            actorId: request.user!.id,
            actorName: request.user!.nickname,
            eventType: 'INSTRUCTIONS_UPDATED',
            summary: `${request.user!.nickname} updated task instructions`,
          },
        });
      }
      if (
        dueDate !== undefined &&
        dueDate?.getTime() !== existing.dueDate?.getTime()
      ) {
        await tx.taskActivity.create({
          data: {
            taskId: existing.id,
            actorId: request.user!.id,
            actorName: request.user!.nickname,
            eventType: 'DEADLINE_CHANGED',
            summary: dueDate
              ? `${request.user!.nickname} updated deadline to ${dueDate.toISOString().slice(0, 10)}`
              : `${request.user!.nickname} cleared the deadline`,
          },
        });
      }
      if (parsed.data.status === 'COMPLETED' && existing.status !== 'COMPLETED') {
        await tx.taskActivity.create({
          data: {
            taskId: existing.id,
            actorId: request.user!.id,
            actorName: request.user!.nickname,
            eventType: 'TASK_COMPLETED',
            summary: `${request.user!.nickname} marked the task completed`,
          },
        });
      }

      return next;
    });

    return { ok: true, data: { task: updated } };
  });

  // Public Sharing Toggle & Link Revocation
  app.post('/tasks/:id/share', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    const canManage = await canManageTaskRecord(prisma, request.user!, existing);
    if (!canManage) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to change sharing settings.' } });
    }

    const parsed = shareConfigSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid share payload.' } });
    }

    const nextEnabled =
      parsed.data.isPublicShared !== undefined
        ? parsed.data.isPublicShared
        : existing.isPublicShared;
    const nextToken = !nextEnabled
      ? null
      : parsed.data.regenerateToken || !existing.shareToken
        ? randomBytes(12).toString('hex')
        : existing.shareToken;

    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.task.update({
        where: { id: existing.id },
        data: {
          isPublicShared: nextEnabled,
          shareToken: nextToken,
          sharedAt: nextEnabled ? existing.sharedAt ?? new Date() : null,
        },
      });
      await tx.taskActivity.create({
        data: {
          taskId: existing.id,
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          eventType: 'SHARING_UPDATED',
          summary: nextEnabled
            ? parsed.data.regenerateToken
              ? `${request.user!.nickname} regenerated the public share link`
              : `${request.user!.nickname} enabled public sharing`
            : `${request.user!.nickname} disabled public sharing`,
        },
      });
      return task;
    });

    return { ok: true, data: { task: updated } };
  });

  // Task Submissions (Individual & Team, Draft & Submit, Versioning & Review)
  app.get('/tasks/:id/submissions', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const task = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!task) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    if (!canViewTask(task, request.user)) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Private task.' } });
    }

    const canManage = await canManageTaskRecord(prisma, request.user!, task);

    let teamIds: string[] = [];
    if (request.user!.rosterMemberId) {
      const memberships = await prisma.projectTeamMember.findMany({
        where: { memberId: request.user!.rosterMemberId },
        select: { teamId: true },
      });
      teamIds = memberships.map((m) => m.teamId);
    }

    const submissions = await prisma.taskSubmission.findMany({
      where: canManage
        ? { taskId: task.id }
        : {
            taskId: task.id,
            OR: [
              { submitterId: request.user!.id },
              ...(teamIds.length > 0 ? [{ projectTeamId: { in: teamIds } }] : []),
            ],
          },
      include: {
        projectTeam: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
    });

    return { ok: true, data: { submissions, canReview: canManage } };
  });

  app.post('/tasks/:id/submissions', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const task = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!task) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    if (!canViewTask(task, request.user)) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Cannot submit to a private task.' } });
    }
    if (task.isDraft) {
      return reply.status(400).send({ ok: false, error: { code: 'TASK_DRAFT', message: 'Submissions are closed while the task is a draft.' } });
    }

    const parsed = submitTaskSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid submission payload.' },
      });
    }

    // Resolve team membership for TEAM tasks
    let resolvedTeamId: string | null = parsed.data.projectTeamId || task.projectTeamId || null;
    if (task.assignmentMode === 'TEAM') {
      if (!resolvedTeamId && task.projectId && request.user!.rosterMemberId) {
        const membership = await prisma.projectTeamMember.findUnique({
          where: {
            projectId_memberId: {
              projectId: task.projectId,
              memberId: request.user!.rosterMemberId,
            },
          },
        });
        resolvedTeamId = membership?.teamId ?? null;
      }
      if (!resolvedTeamId) {
        return reply.status(400).send({
          ok: false,
          error: { code: 'TEAM_REQUIRED', message: 'Team tasks require an assigned project team to submit.' },
        });
      }
      // Verify caller belongs to this team (unless staff/instructor)
      const isManager = await canManageTaskRecord(prisma, request.user!, task);
      if (!isManager) {
        if (!request.user!.rosterMemberId) {
          return reply.status(403).send({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Link your cohort roster identity before submitting for a team.' },
          });
        }
        const memberCheck = await prisma.projectTeamMember.findUnique({
          where: {
            teamId_memberId: {
              teamId: resolvedTeamId,
              memberId: request.user!.rosterMemberId,
            },
          },
        });
        if (!memberCheck) {
          return reply.status(403).send({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'You can only submit on behalf of your own project team.' },
          });
        }
      }
    } else {
      resolvedTeamId = null;
    }

    const deliveryConfig = Array.isArray(task.deliveryConfig)
      ? (task.deliveryConfig as unknown as DeliveryConfigItem[])
      : [];
    const entries = parsed.data.entries as SubmissionEntryItem[];

    if (parsed.data.mode === 'SUBMIT') {
      const validationError = validateSubmissionEntries(deliveryConfig, entries);
      if (validationError) {
        return reply.status(400).send({
          ok: false,
          error: { code: 'DELIVERY_REQUIREMENT_MISSING', message: validationError },
        });
      }
    }

    const now = new Date();
    const isLate = Boolean(task.dueDate && now.getTime() > task.dueDate.getTime());

    const submission = await prisma.$transaction(async (tx) => {
      const scopeWhere = resolvedTeamId
        ? { taskId: task.id, projectTeamId: resolvedTeamId }
        : { taskId: task.id, submitterId: request.user!.id };

      const existingDraft = await tx.taskSubmission.findFirst({
        where: { ...scopeWhere, status: 'DRAFT' },
        orderBy: { version: 'desc' },
      });

      const priorSubmitted = await tx.taskSubmission.findFirst({
        where: { ...scopeWhere, status: { not: 'DRAFT' } },
        orderBy: { version: 'desc' },
      });

      if (parsed.data.mode === 'SUBMIT' && priorSubmitted && !task.allowResubmission) {
        throw new Error('RESUBMISSION_DISABLED');
      }

      if (existingDraft) {
        const updatedDraft = await tx.taskSubmission.update({
          where: { id: existingDraft.id },
          data: {
            status: parsed.data.mode === 'SUBMIT' ? 'SUBMITTED' : 'DRAFT',
            isLate: parsed.data.mode === 'SUBMIT' ? isLate : false,
            entries: entries as unknown as Prisma.InputJsonValue,
            notes: parsed.data.notes ?? null,
            submittedAt: parsed.data.mode === 'SUBMIT' ? now : null,
          },
          include: { projectTeam: { select: { id: true, name: true, code: true } } },
        });
        if (parsed.data.mode === 'SUBMIT') {
          await tx.taskActivity.create({
            data: {
              taskId: task.id,
              actorId: request.user!.id,
              actorName: request.user!.nickname,
              eventType: 'SUBMISSION_RECEIVED',
              summary: `${request.user!.nickname} submitted work (v${updatedDraft.version}${isLate ? ', late' : ''})`,
            },
          });
        }
        return updatedDraft;
      }

      const latestVersion = await tx.taskSubmission.findFirst({
        where: { taskId: task.id, submitterId: request.user!.id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const nextVersion = (latestVersion?.version ?? 0) + 1;

      const created = await tx.taskSubmission.create({
        data: {
          taskId: task.id,
          submitterId: request.user!.id,
          submitterName: request.user!.nickname,
          projectTeamId: resolvedTeamId,
          version: nextVersion,
          status: parsed.data.mode === 'SUBMIT' ? 'SUBMITTED' : 'DRAFT',
          isLate: parsed.data.mode === 'SUBMIT' ? isLate : false,
          entries: entries as unknown as Prisma.InputJsonValue,
          notes: parsed.data.notes ?? null,
          submittedAt: parsed.data.mode === 'SUBMIT' ? now : null,
        },
        include: { projectTeam: { select: { id: true, name: true, code: true } } },
      });

      if (parsed.data.mode === 'SUBMIT') {
        await tx.taskActivity.create({
          data: {
            taskId: task.id,
            actorId: request.user!.id,
            actorName: request.user!.nickname,
            eventType: 'SUBMISSION_RECEIVED',
            summary: `${request.user!.nickname} submitted work (v${created.version}${isLate ? ', late' : ''})`,
          },
        });
      }

      return created;
    }).catch((err: Error) => {
      if (err.message === 'RESUBMISSION_DISABLED') return null;
      throw err;
    });

    if (!submission) {
      return reply.status(409).send({
        ok: false,
        error: { code: 'RESUBMISSION_DISABLED', message: 'Resubmission is disabled for this task.' },
      });
    }

    if (parsed.data.mode === 'SUBMIT' && task.ownerId !== request.user!.id) {
      await notifications.dispatch({
        userIds: [task.ownerId],
        type: 'ANNOUNCEMENT',
        title: `Submission received: ${task.title}`,
        body: `${request.user!.nickname} submitted v${submission.version}${submission.isLate ? ' (Late)' : ''}.`,
        link: `/tasks/${task.slug || task.id}`,
        dedupeKeyPrefix: `task_sub:${submission.id}`,
      });
    }

    return reply.status(201).send({ ok: true, data: { submission } });
  });

  app.patch('/tasks/:id/submissions/:submissionId/review', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id, submissionId } = request.params as { id: string; submissionId: string };
    const task = await prisma.task.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!task) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    const canManage = await canManageTaskRecord(prisma, request.user!, task);
    if (!canManage) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the task creator, assigned instructor, or staff can review submissions.' } });
    }

    const parsed = reviewSubmissionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid review payload.' },
      });
    }

    const existing = await prisma.taskSubmission.findFirst({
      where: { id: submissionId, taskId: task.id },
    });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Submission not found.' } });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.taskSubmission.update({
        where: { id: submissionId },
        data: {
          status: parsed.data.status,
          feedback: parsed.data.feedback ?? null,
          reviewerId: request.user!.id,
          reviewerName: request.user!.nickname,
          reviewedAt: new Date(),
        },
        include: { projectTeam: { select: { id: true, name: true, code: true } } },
      });

      await tx.taskActivity.create({
        data: {
          taskId: task.id,
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          eventType: 'FEEDBACK_PROVIDED',
          summary: `${request.user!.nickname} reviewed ${existing.submitterName}'s submission (${parsed.data.status})`,
        },
      });

      return sub;
    });

    if (existing.submitterId !== request.user!.id) {
      await notifications.dispatch({
        userIds: [existing.submitterId],
        type: 'ANNOUNCEMENT',
        title: `Feedback on ${task.title}`,
        body: `Status: ${parsed.data.status.replace(/_/g, ' ')}${parsed.data.feedback ? ` — ${parsed.data.feedback.slice(0, 120)}` : ''}`,
        link: `/tasks/${task.slug || task.id}`,
        dedupeKeyPrefix: `task_review:${existing.id}:${parsed.data.status}`,
      });
    }

    return { ok: true, data: { submission: updated } };
  });

  app.delete('/tasks/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.task.findUnique({
      where: { id },
      include: { attachments: true },
    });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    const isStaff = isStaffRole(request.user!.role);
    if (existing.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to delete this task.' } });
    }
    for (const att of existing.attachments) {
      if (att.assetId) {
        await storage.deleteAsset(request.user!, att.assetId).catch(() => undefined);
      }
    }
    await prisma.task.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });

  // Legacy base64 upload endpoint removed in favor of signed direct Cloudinary uploads
  app.post('/tasks/:id/attachments/upload', async (_request, reply) => {
    return reply.status(410).send({
      ok: false,
      error: {
        code: 'DIRECT_UPLOAD_REQUIRED',
        message: 'Direct server uploads are retired. Use /api/v1/storage/authorize and /api/v1/storage/register.',
      },
    });
  });

  // External Link Attachment (Drive, Docs, Sheets, GitHub, YouTube, Website)
  app.post('/tasks/:id/attachments/link', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    if (!canViewTask(task, request.user)) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    }
    const parsed = linkAttachmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Enter a valid URL and title.' } });
    }

    const attachment = await prisma.taskAttachment.create({
      data: {
        taskId: id,
        uploaderId: request.user!.id,
        uploaderName: request.user!.nickname,
        kind: detectLinkKind(parsed.data.url, parsed.data.kind),
        title: parsed.data.title,
        externalUrl: parsed.data.url,
      },
    });

    return reply.status(201).send({ ok: true, data: { attachment } });
  });

  // Serve uploaded file with strict authorization check via Cloudinary signed URL
  app.get('/tasks/attachments/:attachmentId/file', async (request, reply) => {
    const { attachmentId } = request.params as { attachmentId: string };
    const att = await prisma.taskAttachment.findUnique({
      where: { id: attachmentId },
      include: { task: true },
    });
    if (!att) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'File not found.' } });
    }
    if (!canViewTask(att.task, request.user)) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not authorized to view this file.' } });
    }
    if (att.assetId) {
      const delivery = await storage.getAuthorizedDeliveryUrl(request.user ?? null, att.assetId);
      return reply.redirect(delivery.url);
    }
    return reply.status(410).send({
      ok: false,
      error: { code: 'LEGACY_STORAGE_UNAVAILABLE', message: 'This legacy file is no longer available on local disk storage.' },
    });
  });

  app.delete('/tasks/attachments/:attachmentId', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { attachmentId } = request.params as { attachmentId: string };
    const att = await prisma.taskAttachment.findUnique({
      where: { id: attachmentId },
      include: { task: true },
    });
    if (!att) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Attachment not found.' } });
    }
    const isStaff = isStaffRole(request.user!.role);
    if (att.uploaderId !== request.user!.id && att.task.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed to remove this attachment.' } });
    }
    if (att.assetId) {
      await storage.deleteAsset(request.user!, att.assetId).catch(() => undefined);
    }
    await prisma.taskAttachment.delete({ where: { id: attachmentId } });
    return { ok: true, data: { deleted: true } };
  });

  // Task Comments
  app.post('/tasks/:id/comments', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task || !canViewTask(task, request.user)) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
    }
    const body = (request.body as { body?: string })?.body?.trim();
    if (!body || body.length < 1 || body.length > 2000) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Comment cannot be empty.' } });
    }
    const comment = await prisma.taskComment.create({
      data: {
        taskId: id,
        authorId: request.user!.id,
        authorName: request.user!.nickname,
        body,
      },
    });
    return reply.status(201).send({ ok: true, data: { comment } });
  });

  // Groups
  app.get('/groups', async () => {
    const groups = await prisma.taskGroup.findMany({
      include: { _count: { select: { tasks: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return { ok: true, data: { groups } };
  });

  app.post('/groups', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const parsed = createGroupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid group.' } });
    }
    const group = await prisma.taskGroup.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        courseName: parsed.data.courseName ?? null,
        memberIds: parsed.data.memberIds,
        ownerId: request.user!.id,
        ownerName: request.user!.nickname,
      },
    });
    return reply.status(201).send({ ok: true, data: { group } });
  });

  app.delete('/groups/:id', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.taskGroup.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ ok: false, error: { code: 'NOT_FOUND', message: 'Group not found.' } });
    }
    const isStaff = isStaffRole(request.user!.role);
    if (existing.ownerId !== request.user!.id && !isStaff) {
      return reply.status(403).send({ ok: false, error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
    }
    await prisma.taskGroup.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });
}
