import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Prisma, type PrismaClient } from '@prisma/client';
import { slugifyTitle } from '@cloudhub/shared';
import {
  autoFormTeamsSchema,
  createProjectSchema,
  createProjectTeamSchema,
  shareConfigSchema,
  updateProjectSchema,
  updateProjectTeamSchema,
} from '@cloudhub/validation';
import { isStaffRole, requireAuth, requireProjectManagerAuth } from '../lib/auth.js';
import { NotificationService } from '../lib/notifications.js';

async function generateUniqueProjectSlug(prisma: PrismaClient, title: string): Promise<string> {
  const base = slugifyTitle(title);
  let candidate = base;
  for (let i = 0; i < 6; i += 1) {
    const existing = await prisma.project.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    candidate = `${base}-${randomBytes(2).toString('hex')}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

function parseDateOpt(raw: string | null | undefined, endOfDay = false): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T${endOfDay ? '23:59:00' : '09:00:00'}Z`);
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function computeTaskProgress(tasks: Array<{ status: string }>) {
  const activeTasks = tasks.filter((t) => t.status !== 'CANCELLED');
  const total = activeTasks.length;
  const completed = activeTasks.filter((t) => t.status === 'COMPLETED').length;
  const inProgress = activeTasks.filter(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'IN_REVIEW',
  ).length;
  const blocked = activeTasks.filter((t) => t.status === 'BLOCKED').length;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, inProgress, blocked, progressPct };
}

export async function registerProjectRoutes(app: FastifyInstance, prisma: PrismaClient) {
  const notifications = new NotificationService(prisma);

  // ===========================================================================
  // 1. List Projects with Real Task-Derived Progress & Unassigned Student Counts
  // ===========================================================================
  app.get('/projects', async () => {
    const [projects, activeStudentCount] = await Promise.all([
      prisma.project.findMany({
        include: {
          teams: {
            include: {
              leader: true,
              members: { include: { member: true } },
              tasks: { select: { id: true, status: true } },
            },
            orderBy: { name: 'asc' },
          },
          tasks: {
            select: {
              id: true,
              status: true,
              priority: true,
              dueDate: true,
              projectTeamId: true,
            },
          },
          _count: { select: { memberships: true } },
        },
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
      }),
      prisma.cohortMember.count({
        where: { isActive: true, leadershipRole: { not: 'SUPERVISOR' } },
      }),
    ]);

    const mapped = projects.map((p) => {
      const progress = computeTaskProgress(p.tasks);
      const assignedStudents = p._count.memberships;
      return {
        ...p,
        progress,
        assignedStudents,
        totalActiveStudents: activeStudentCount,
        unassignedStudentsCount: Math.max(0, activeStudentCount - assignedStudents),
      };
    });

    return { ok: true, data: { projects: mapped } };
  });

  // ===========================================================================
  // 2. Project Detail Workspace (Teams, Roster Availability, Unassigned, Tasks, History)
  // ===========================================================================
  app.get('/projects/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const [project, roster] = await Promise.all([
      prisma.project.findFirst({
        where: { OR: [{ id }, { slug: id }] },
        include: {
          teams: {
            include: {
              leader: true,
              members: {
                include: { member: true },
                orderBy: { joinedAt: 'asc' },
              },
              tasks: {
                include: {
                  _count: { select: { attachments: true, comments: true } },
                },
                orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
              },
            },
            orderBy: { name: 'asc' },
          },
          tasks: {
            include: {
              projectTeam: { select: { id: true, name: true, code: true } },
              attachments: {
                select: {
                  id: true,
                  kind: true,
                  title: true,
                  filename: true,
                  externalUrl: true,
                },
              },
              _count: { select: { comments: true } },
            },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
          },
          history: {
            include: {
              team: { select: { id: true, name: true } },
              member: { select: { id: true, displayName: true, avatar: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 80,
          },
        },
      }),
      prisma.cohortMember.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { displayName: 'asc' }],
      }),
    ]);

    if (!project) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Project not found.' },
      });
    }

    const assignedTeamByMember = new Map<string, { teamId: string; teamName: string }>();
    for (const team of project.teams) {
      for (const tm of team.members) {
        assignedTeamByMember.set(tm.memberId, { teamId: team.id, teamName: team.name });
      }
    }

    const studentRoster = roster
      .filter((m) => m.leadershipRole !== 'SUPERVISOR')
      .map((m) => {
        const assignment = assignedTeamByMember.get(m.id) ?? null;
        return {
          ...m,
          assignedTeamId: assignment?.teamId ?? null,
          assignedTeamName: assignment?.teamName ?? null,
        };
      });

    const unassignedStudents = studentRoster.filter((m) => !m.assignedTeamId);

    const teamsWithProgress = project.teams.map((t) => ({
      ...t,
      progress: computeTaskProgress(t.tasks),
    }));

    return {
      ok: true,
      data: {
        project: {
          ...project,
          teams: teamsWithProgress,
          progress: computeTaskProgress(project.tasks),
        },
        roster: studentRoster,
        unassignedStudents,
      },
    };
  });

  // ===========================================================================
  // 3. Dedicated Team Workspace View
  // ===========================================================================
  app.get('/projects/:id/teams/:teamId', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { id, teamId } = request.params as { id: string; teamId: string };

    const team = await prisma.projectTeam.findFirst({
      where: { id: teamId, projectId: id },
      include: {
        project: true,
        leader: true,
        members: {
          include: { member: true },
          orderBy: { joinedAt: 'asc' },
        },
        tasks: {
          include: {
            attachments: { orderBy: { createdAt: 'desc' } },
            comments: { orderBy: { createdAt: 'asc' } },
          },
          orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        },
        history: {
          include: { member: { select: { id: true, displayName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 40,
        },
      },
    });

    if (!team) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Project team not found.' },
      });
    }

    return {
      ok: true,
      data: {
        team: {
          ...team,
          progress: computeTaskProgress(team.tasks),
        },
      },
    };
  });

  // ===========================================================================
  // 4. Create / Update / Delete Project (Admin, Supervisor, Track Leader ONLY)
  // ===========================================================================
  app.post('/projects', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;

    const parsed = createProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid project details.',
        },
      });
    }

    const startDate = parseDateOpt(parsed.data.startDate, false) ?? null;
    const dueDate = parseDateOpt(parsed.data.dueDate, true) ?? null;
    if (startDate && dueDate && dueDate.getTime() < startDate.getTime()) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'INVALID_DATES', message: 'Deadline must be on or after the start date.' },
      });
    }

    const slug = await generateUniqueProjectSlug(prisma, parsed.data.title);

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          slug,
          title: parsed.data.title,
          description: parsed.data.description ?? null,
          courseName: parsed.data.courseName || null,
          objectives: parsed.data.objectives ?? null,
          instructions: parsed.data.instructions ?? null,
          startDate,
          dueDate,
          timezone: parsed.data.timezone ?? 'Africa/Cairo',
          status: parsed.data.status,
          teamSize: parsed.data.teamSize,
          maxTeams: parsed.data.maxTeams ?? null,
          resources: parsed.data.resources as Prisma.InputJsonValue,
          isPublicShared: parsed.data.isPublicShared ?? false,
          shareToken: parsed.data.isPublicShared ? randomBytes(12).toString('hex') : null,
          sharedAt: parsed.data.isPublicShared ? new Date() : null,
          createdById: request.user!.id,
          createdByName: request.user!.nickname,
        },
      });

      await tx.projectAssignmentHistory.create({
        data: {
          projectId: created.id,
          action: 'PROJECT_CREATED',
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          details: { title: created.title, teamSize: created.teamSize },
        },
      });

      return created;
    });

    await notifications.dispatchToCohort({
      excludeUserId: request.user!.id,
      type: 'ANNOUNCEMENT',
      title: `New Project: ${project.title}`,
      body: `${project.courseName ? `${project.courseName} · ` : ''}Teams of ${project.teamSize}${
        project.dueDate ? ` · Due ${project.dueDate.toISOString().slice(0, 10)}` : ''
      }`,
      link: `/projects/${project.id}`,
      dedupeKeyPrefix: `project_created:${project.id}`,
    });

    return reply.status(201).send({ ok: true, data: { project } });
  });

  app.patch('/projects/:id', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.project.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Project not found.' },
      });
    }

    const parsed = updateProjectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid project update.',
        },
      });
    }

    const startDate = parseDateOpt(parsed.data.startDate, false);
    const dueDate = parseDateOpt(parsed.data.dueDate, true);

    const updated = await prisma.project.update({
      where: { id },
      data: {
        ...parsed.data,
        startDate,
        dueDate,
        resources:
          parsed.data.resources !== undefined
            ? (parsed.data.resources as Prisma.InputJsonValue)
            : undefined,
      },
    });

    return { ok: true, data: { project: updated } };
  });

  app.post('/projects/:id/share', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.project.findFirst({
      where: { OR: [{ id }, { slug: id }] },
    });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Project not found.' },
      });
    }
    const parsed = shareConfigSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid share configuration.' },
      });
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

    const updated = await prisma.project.update({
      where: { id: existing.id },
      data: {
        isPublicShared: nextEnabled,
        shareToken: nextToken,
        sharedAt: nextEnabled ? existing.sharedAt ?? new Date() : null,
      },
    });
    return { ok: true, data: { project: updated } };
  });

  app.delete('/projects/:id', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.project.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Project not found.' },
      });
    }
    await prisma.project.delete({ where: { id } });
    return { ok: true, data: { deleted: true } };
  });

  // ===========================================================================
  // 5. Team Formation — Enforces 1 Team per Student per Project (DB + Serializable Tx)
  // ===========================================================================
  app.post('/projects/:id/teams', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id: projectId } = request.params as { id: string };

    const parsed = createProjectTeamSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid team payload.',
        },
      });
    }

    const uniqueMemberIds = Array.from(new Set(parsed.data.memberIds));
    if (uniqueMemberIds.length !== parsed.data.memberIds.length) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'DUPLICATE_MEMBER_IN_PAYLOAD',
          message: 'A student cannot be listed twice in the same team.',
        },
      });
    }

    if (
      parsed.data.leaderMemberId &&
      uniqueMemberIds.length > 0 &&
      !uniqueMemberIds.includes(parsed.data.leaderMemberId)
    ) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'INVALID_TEAM_LEADER',
          message: 'The selected team leader must be a member of this team.',
        },
      });
    }

    try {
      const team = await prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findUnique({
            where: { id: projectId },
            include: { _count: { select: { teams: true } } },
          });
          if (!project) {
            throw Object.assign(new Error('Project not found.'), { statusCode: 404, code: 'NOT_FOUND' });
          }

          if (project.maxTeams && project._count.teams >= project.maxTeams) {
            throw Object.assign(
              new Error(`Maximum number of teams (${project.maxTeams}) reached for this project.`),
              { statusCode: 400, code: 'MAX_TEAMS_REACHED' },
            );
          }

          if (uniqueMemberIds.length > 0) {
            const conflicts = await tx.projectTeamMember.findMany({
              where: { projectId, memberId: { in: uniqueMemberIds } },
              include: {
                member: { select: { displayName: true } },
                team: { select: { name: true } },
              },
            });
            if (conflicts.length > 0) {
              const names = conflicts.map((c) => `${c.member.displayName} (${c.team.name})`).join(', ');
              throw Object.assign(
                new Error(`Student already assigned to another team in this project: ${names}`),
                { statusCode: 409, code: 'STUDENT_ALREADY_ASSIGNED_IN_PROJECT' },
              );
            }
          }

          const createdTeam = await tx.projectTeam.create({
            data: {
              projectId,
              name: parsed.data.name,
              code: parsed.data.code || null,
              leaderMemberId: parsed.data.leaderMemberId || null,
              notes: parsed.data.notes || null,
            },
          });

          if (uniqueMemberIds.length > 0) {
            await tx.projectTeamMember.createMany({
              data: uniqueMemberIds.map((memberId) => ({
                projectId,
                teamId: createdTeam.id,
                memberId,
              })),
            });

            await tx.projectAssignmentHistory.createMany({
              data: uniqueMemberIds.map((memberId) => ({
                projectId,
                teamId: createdTeam.id,
                memberId,
                action: 'ASSIGNED',
                actorId: request.user!.id,
                actorName: request.user!.nickname,
                details: { teamName: createdTeam.name },
              })),
            });
          } else {
            await tx.projectAssignmentHistory.create({
              data: {
                projectId,
                teamId: createdTeam.id,
                action: 'TEAM_CREATED',
                actorId: request.user!.id,
                actorName: request.user!.nickname,
                details: { teamName: createdTeam.name },
              },
            });
          }

          return tx.projectTeam.findUniqueOrThrow({
            where: { id: createdTeam.id },
            include: {
              leader: true,
              members: { include: { member: { include: { linkedUser: { select: { id: true } } } } } },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      // Notify linked User accounts assigned to this team
      const linkedUserIds = team.members
        .map((m) => m.member.linkedUser?.id)
        .filter((uid): uid is string => Boolean(uid));
      if (linkedUserIds.length > 0) {
        await notifications.dispatch({
          userIds: linkedUserIds,
          type: 'TASK_REMINDER',
          title: `Assigned to ${team.name}`,
          body: `You have been assigned to ${team.name}. Open your team workspace to view deliverables.`,
          link: `/projects/${projectId}/teams/${team.id}`,
          dedupeKeyPrefix: `project_team_assign:${team.id}`,
        });
      }

      return reply.status(201).send({ ok: true, data: { team } });
    } catch (err: unknown) {
      const e = err as { code?: string; statusCode?: number; message?: string };
      if (e?.code === 'P2002') {
        return reply.status(409).send({
          ok: false,
          error: {
            code: 'STUDENT_ALREADY_ASSIGNED_IN_PROJECT',
            message:
              'A student can only belong to one team per project (or a team with that name already exists).',
          },
        });
      }
      if (e?.statusCode) {
        return reply.status(e.statusCode).send({
          ok: false,
          error: { code: e.code ?? 'TEAM_ERROR', message: e.message ?? 'Could not create team.' },
        });
      }
      throw err;
    }
  });

  // Auto-form teams for remaining unassigned students (supports incomplete remainder teams cleanly)
  app.post('/projects/:id/teams/auto-form', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id: projectId } = request.params as { id: string };
    const parsed = autoFormTeamsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid auto-form parameters.' },
      });
    }

    try {
      const createdTeams = await prisma.$transaction(
        async (tx) => {
          const project = await tx.project.findUnique({
            where: { id: projectId },
            include: { teams: { select: { name: true } }, memberships: { select: { memberId: true } } },
          });
          if (!project) {
            throw Object.assign(new Error('Project not found.'), { statusCode: 404, code: 'NOT_FOUND' });
          }

          const size = parsed.data.teamSize ?? project.teamSize;
          const assignedSet = new Set(project.memberships.map((m) => m.memberId));
          const unassigned = await tx.cohortMember.findMany({
            where: {
              isActive: true,
              leadershipRole: { not: 'SUPERVISOR' },
              id: { notIn: Array.from(assignedSet) },
            },
            orderBy: [{ sortOrder: 'asc' }, { displayName: 'asc' }],
          });

          if (unassigned.length === 0) {
            return [];
          }

          const existingNames = new Set(project.teams.map((t) => t.name.toLowerCase()));
          let teamNumber = project.teams.length + 1;
          const out: Array<{ id: string; name: string; code: string | null; leaderMemberId: string | null }> = [];

          for (let i = 0; i < unassigned.length; i += size) {
            if (project.maxTeams && project.teams.length + out.length >= project.maxTeams) {
              break;
            }
            const chunk = unassigned.slice(i, i + size);
            let candidateName = `${parsed.data.prefix} ${String(teamNumber).padStart(2, '0')}`;
            while (existingNames.has(candidateName.toLowerCase())) {
              teamNumber += 1;
              candidateName = `${parsed.data.prefix} ${String(teamNumber).padStart(2, '0')}`;
            }
            existingNames.add(candidateName.toLowerCase());
            teamNumber += 1;

            const t = await tx.projectTeam.create({
              data: {
                projectId,
                name: candidateName,
                code: `T${String(out.length + 1).padStart(2, '0')}`,
                leaderMemberId: chunk[0]?.id ?? null,
              },
            });

            await tx.projectTeamMember.createMany({
              data: chunk.map((m) => ({
                projectId,
                teamId: t.id,
                memberId: m.id,
              })),
            });

            await tx.projectAssignmentHistory.createMany({
              data: chunk.map((m) => ({
                projectId,
                teamId: t.id,
                memberId: m.id,
                action: 'ASSIGNED',
                actorId: request.user!.id,
                actorName: request.user!.nickname,
                details: { teamName: candidateName, mode: 'AUTO_FORM' },
              })),
            });

            out.push(t);
          }

          return out;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      return reply.status(201).send({
        ok: true,
        data: { createdCount: createdTeams.length, teams: createdTeams },
      });
    } catch (err: unknown) {
      const e = err as { code?: string; statusCode?: number; message?: string };
      if (e?.code === 'P2002') {
        return reply.status(409).send({
          ok: false,
          error: {
            code: 'STUDENT_ALREADY_ASSIGNED_IN_PROJECT',
            message: 'Concurrent team formation detected. Refresh and try again.',
          },
        });
      }
      if (e?.statusCode) {
        return reply.status(e.statusCode).send({
          ok: false,
          error: { code: e.code ?? 'AUTO_FORM_ERROR', message: e.message ?? 'Auto-form failed.' },
        });
      }
      throw err;
    }
  });

  // Update team members / leader / notes while preserving ProjectAssignmentHistory!
  app.patch('/projects/:id/teams/:teamId', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id: projectId, teamId } = request.params as { id: string; teamId: string };
    const parsed = updateProjectTeamSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid team update.',
        },
      });
    }

    try {
      const updatedTeam = await prisma.$transaction(
        async (tx) => {
          const existing = await tx.projectTeam.findFirst({
            where: { id: teamId, projectId },
            include: { members: true },
          });
          if (!existing) {
            throw Object.assign(new Error('Team not found.'), { statusCode: 404, code: 'NOT_FOUND' });
          }

          if (parsed.data.memberIds !== undefined) {
            const nextIds = Array.from(new Set(parsed.data.memberIds));
            const currentIds = new Set(existing.members.map((m) => m.memberId));
            const toAdd = nextIds.filter((id) => !currentIds.has(id));
            const toRemove = Array.from(currentIds).filter((id) => !nextIds.includes(id));

            if (toAdd.length > 0) {
              const conflicts = await tx.projectTeamMember.findMany({
                where: { projectId, memberId: { in: toAdd } },
                include: {
                  member: { select: { displayName: true } },
                  team: { select: { name: true } },
                },
              });
              if (conflicts.length > 0) {
                const names = conflicts.map((c) => `${c.member.displayName} (${c.team.name})`).join(', ');
                throw Object.assign(
                  new Error(`Student already assigned to another team in this project: ${names}`),
                  { statusCode: 409, code: 'STUDENT_ALREADY_ASSIGNED_IN_PROJECT' },
                );
              }

              await tx.projectTeamMember.createMany({
                data: toAdd.map((memberId) => ({ projectId, teamId, memberId })),
              });
              await tx.projectAssignmentHistory.createMany({
                data: toAdd.map((memberId) => ({
                  projectId,
                  teamId,
                  memberId,
                  action: 'ASSIGNED',
                  actorId: request.user!.id,
                  actorName: request.user!.nickname,
                  details: { teamName: parsed.data.name ?? existing.name, reason: parsed.data.reason ?? null },
                })),
              });
            }

            if (toRemove.length > 0) {
              await tx.projectTeamMember.deleteMany({
                where: { teamId, memberId: { in: toRemove } },
              });
              await tx.projectAssignmentHistory.createMany({
                data: toRemove.map((memberId) => ({
                  projectId,
                  teamId,
                  memberId,
                  action: 'REMOVED',
                  actorId: request.user!.id,
                  actorName: request.user!.nickname,
                  details: { teamName: parsed.data.name ?? existing.name, reason: parsed.data.reason ?? null },
                })),
              });
            }
          }

          if (
            parsed.data.leaderMemberId !== undefined &&
            parsed.data.leaderMemberId !== existing.leaderMemberId
          ) {
            await tx.projectAssignmentHistory.create({
              data: {
                projectId,
                teamId,
                memberId: parsed.data.leaderMemberId || null,
                action: 'LEADER_SET',
                actorId: request.user!.id,
                actorName: request.user!.nickname,
                details: { previousLeaderId: existing.leaderMemberId },
              },
            });
          }

          return tx.projectTeam.update({
            where: { id: teamId },
            data: {
              ...(parsed.data.name ? { name: parsed.data.name } : {}),
              ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
              ...(parsed.data.leaderMemberId !== undefined
                ? { leaderMemberId: parsed.data.leaderMemberId || null }
                : {}),
            },
            include: {
              leader: true,
              members: { include: { member: true } },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      return { ok: true, data: { team: updatedTeam } };
    } catch (err: unknown) {
      const e = err as { code?: string; statusCode?: number; message?: string };
      if (e?.code === 'P2002') {
        return reply.status(409).send({
          ok: false,
          error: {
            code: 'STUDENT_ALREADY_ASSIGNED_IN_PROJECT',
            message: 'Student is already assigned to a team in this project.',
          },
        });
      }
      if (e?.statusCode) {
        return reply.status(e.statusCode).send({
          ok: false,
          error: { code: e.code ?? 'TEAM_UPDATE_ERROR', message: e.message ?? 'Could not update team.' },
        });
      }
      throw err;
    }
  });

  app.delete('/projects/:id/teams/:teamId', async (request, reply) => {
    if (!(await requireProjectManagerAuth(request, reply, prisma))) return;
    const { id: projectId, teamId } = request.params as { id: string; teamId: string };
    const existing = await prisma.projectTeam.findFirst({
      where: { id: teamId, projectId },
      include: { members: true },
    });
    if (!existing) {
      return reply.status(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Team not found.' },
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.projectAssignmentHistory.create({
        data: {
          projectId,
          action: 'TEAM_DELETED',
          actorId: request.user!.id,
          actorName: request.user!.nickname,
          details: {
            teamName: existing.name,
            releasedMemberIds: existing.members.map((m) => m.memberId),
          },
        },
      });
      await tx.projectTeam.delete({ where: { id: teamId } });
    });

    return { ok: true, data: { deleted: true } };
  });
}
