import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';

/**
 * Public read-only brief endpoints for shared Tasks & Projects.
 * Strictly strips all private data: submissions, feedback, grades,
 * private comments, team member identities, and internal activity.
 */
export async function registerPublicShareRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
) {
  app.get('/public/tasks/:slugOrId', async (request, reply) => {
    const { slugOrId } = request.params as { slugOrId: string };
    const { token } = (request.query as { token?: string }) ?? {};

    const task = await prisma.task.findFirst({
      where: {
        OR: [{ id: slugOrId }, { slug: slugOrId }],
      },
      include: {
        project: {
          select: {
            id: true,
            slug: true,
            title: true,
            courseName: true,
            dueDate: true,
            timezone: true,
            isPublicShared: true,
          },
        },
        attachments: {
          select: {
            id: true,
            kind: true,
            title: true,
            filename: true,
            externalUrl: true,
            mimeType: true,
            sizeBytes: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!task || !task.isPublicShared || task.isDraft) {
      return reply.status(404).send({
        ok: false,
        error: {
          code: 'PUBLIC_SHARING_DISABLED',
          message: 'This task brief is private or public sharing has been disabled.',
        },
      });
    }

    if (token && task.shareToken && token !== task.shareToken) {
      return reply.status(403).send({
        ok: false,
        error: {
          code: 'SHARE_LINK_REVOKED',
          message: 'This share link has been revoked or replaced.',
        },
      });
    }

    // Only expose public link attachments or non-private brief info
    const publicResources = task.attachments.filter((a) => a.kind !== 'UPLOAD' && a.externalUrl);

    return {
      ok: true,
      data: {
        task: {
          id: task.id,
          slug: task.slug,
          title: task.title,
          summary: task.summary,
          description: task.description,
          instructions: task.instructions,
          completionCriteria: task.completionCriteria,
          taskType: task.taskType,
          courseName: task.courseName,
          topic: task.topic,
          startDate: task.startDate,
          dueDate: task.dueDate,
          timezone: task.timezone,
          estimatedMinutes: task.estimatedMinutes,
          priority: task.priority,
          status: task.status,
          assignmentMode: task.assignmentMode,
          allowResubmission: task.allowResubmission,
          ownerName: task.ownerName,
          linkedUrl: task.linkedUrl,
          tags: task.tags,
          requirements: task.requirements,
          deliveryConfig: task.deliveryConfig,
          publicResources,
          project: task.project && task.project.isPublicShared
            ? {
                id: task.project.id,
                slug: task.project.slug,
                title: task.project.title,
                courseName: task.project.courseName,
              }
            : null,
          sharedAt: task.sharedAt,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        },
      },
    };
  });

  app.get('/public/projects/:slugOrId', async (request, reply) => {
    const { slugOrId } = request.params as { slugOrId: string };
    const { token } = (request.query as { token?: string }) ?? {};

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: slugOrId }, { slug: slugOrId }],
      },
      include: {
        tasks: {
          where: { isDraft: false, visibility: 'COHORT' },
          select: {
            id: true,
            slug: true,
            title: true,
            summary: true,
            taskType: true,
            dueDate: true,
            timezone: true,
            priority: true,
            status: true,
            assignmentMode: true,
            isPublicShared: true,
          },
          orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!project || !project.isPublicShared) {
      return reply.status(404).send({
        ok: false,
        error: {
          code: 'PUBLIC_SHARING_DISABLED',
          message: 'This project brief is private or public sharing has been disabled.',
        },
      });
    }

    if (token && project.shareToken && token !== project.shareToken) {
      return reply.status(403).send({
        ok: false,
        error: {
          code: 'SHARE_LINK_REVOKED',
          message: 'This share link has been revoked or replaced.',
        },
      });
    }

    return {
      ok: true,
      data: {
        project: {
          id: project.id,
          slug: project.slug,
          title: project.title,
          description: project.description,
          courseName: project.courseName,
          objectives: project.objectives,
          instructions: project.instructions,
          startDate: project.startDate,
          dueDate: project.dueDate,
          timezone: project.timezone,
          status: project.status,
          teamSize: project.teamSize,
          resources: project.resources,
          createdByName: project.createdByName,
          tasks: project.tasks,
          sharedAt: project.sharedAt,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
        },
      },
    };
  });
}
