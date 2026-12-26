import { describe, expect, it, vi } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { canManageProjectsRole, canSyncProblemsRole } from '@cloudhub/shared';
import {
  createProjectSchema,
  createProjectTeamSchema,
  updateProblemProgressSchema,
  updateSlotProgressSchema,
} from '@cloudhub/validation';
import { requireProblemSyncAuth, requireProjectManagerAuth } from '../../src/lib/auth.js';
import { SyncConflictError, SyncService } from '../../src/sync/index.js';

function mockReply() {
  const res = {
    statusCode: 200,
    payload: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(body: unknown) {
      this.payload = body;
      return this;
    },
  };
  return res as unknown as FastifyReply & { statusCode: number; payload: unknown };
}

describe('Role & leadership authorization (anti-spoofing)', () => {
  it('enforces project management roles strictly', () => {
    expect(canManageProjectsRole('ADMIN')).toBe(true);
    expect(canManageProjectsRole('SUPERVISOR')).toBe(true);
    expect(canManageProjectsRole('TRACK_LEADER')).toBe(true);
    expect(canManageProjectsRole('MODERATOR')).toBe(false);
    expect(canManageProjectsRole('MEMBER')).toBe(false);
    expect(canManageProjectsRole('VISITOR')).toBe(false);
  });

  it('enforces problem-solving sync roles strictly', () => {
    expect(canSyncProblemsRole('ADMIN')).toBe(true);
    expect(canSyncProblemsRole('SUPERVISOR')).toBe(true);
    expect(canSyncProblemsRole('TRACK_LEADER')).toBe(true);
    expect(canSyncProblemsRole('MODERATOR')).toBe(true);
    expect(canSyncProblemsRole('MEMBER')).toBe(false);
    expect(canSyncProblemsRole('VISITOR')).toBe(false);
  });

  it('rejects a MEMBER spoofing nickname "Ahmed Maher" without verified role or linked rosterMemberId', async () => {
    const prisma = {
      cohortMember: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient;

    const req = {
      user: {
        id: 'u-spoof',
        nickname: 'Ahmed_Maher',
        role: 'MEMBER',
        rosterMemberId: null,
      },
    } as unknown as FastifyRequest;

    const rep1 = mockReply();
    expect(await requireProjectManagerAuth(req, rep1, prisma)).toBe(false);
    expect(rep1.statusCode).toBe(403);

    const rep2 = mockReply();
    expect(await requireProblemSyncAuth(req, rep2, prisma)).toBe(false);
    expect(rep2.statusCode).toBe(403);
  });

  it('authorizes a verified linked CohortMember with SUPERVISOR / LEADER leadershipRole', async () => {
    const prisma = {
      cohortMember: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          if (where.id === 'cm-supervisor') {
            return { leadershipRole: 'SUPERVISOR', isActive: true };
          }
          if (where.id === 'cm-mahmoud') {
            return { leadershipRole: 'LEADER', isActive: true };
          }
          return { leadershipRole: 'NONE', isActive: true };
        }),
      },
    } as unknown as PrismaClient;

    const supReq = {
      user: { id: 'u1', nickname: 'ahmed', role: 'MEMBER', rosterMemberId: 'cm-supervisor' },
    } as unknown as FastifyRequest;
    expect(await requireProjectManagerAuth(supReq, mockReply(), prisma)).toBe(true);
    expect(await requireProblemSyncAuth(supReq, mockReply(), prisma)).toBe(true);

    const mahmoudReq = {
      user: { id: 'u2', nickname: 'mahmoud', role: 'MEMBER', rosterMemberId: 'cm-mahmoud' },
    } as unknown as FastifyRequest;
    // Leader Mahmoud CAN sync problem-solving schedule, CANNOT create projects
    expect(await requireProblemSyncAuth(mahmoudReq, mockReply(), prisma)).toBe(true);
    const repProj = mockReply();
    expect(await requireProjectManagerAuth(mahmoudReq, repProj, prisma)).toBe(false);
    expect(repProj.statusCode).toBe(403);
  });
});

describe('SyncService concurrent duplicate protection', () => {
  it('blocks concurrent duplicate sync requests with SyncConflictError', async () => {
    let releaseReader!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseReader = resolve;
    });

    const prisma = {
      externalIntegration: {
        findUnique: vi.fn(async () => ({
          id: 'int-sched',
          key: 'schedule-lock-test',
          sourceId: 'sheet-123',
          sheetName: '0',
          columnMapping: {},
        })),
        update: vi.fn(async () => ({})),
      },
      syncRun: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: 'run-1' })),
        update: vi.fn(async () => ({})),
      },
      scheduleVersion: {
        findFirst: vi.fn(async () => ({
          id: 'v1',
          versionNumber: 1,
          sourceChecksum: 'same',
          events: [],
        })),
      },
      syncError: {
        create: vi.fn(async () => ({})),
      },
    } as unknown as PrismaClient;

    const svc = new SyncService(prisma);
    const slowReader = {
      readSheet: async () => {
        await gate;
        return {
          spreadsheetId: 'sheet-123',
          sheetName: 'Week 1',
          values: [
            ['Day', 'Start', 'End', 'Course', 'Type'],
            ['Sunday', '09:00', '12:00', 'Python', 'LECTURE'],
          ],
        };
      },
    };

    const firstPromise = svc.syncSchedule({
      integrationKey: 'schedule-lock-test',
      reader: slowReader,
      trigger: 'MANUAL',
    });

    // Give first call microtask tick to acquire lock
    await new Promise((r) => setTimeout(r, 15));

    await expect(
      svc.syncSchedule({
        integrationKey: 'schedule-lock-test',
        reader: slowReader,
        trigger: 'MANUAL',
      }),
    ).rejects.toBeInstanceOf(SyncConflictError);

    releaseReader();
    await firstPromise;
  });
});

describe('Projects, Teams & LeetCode schemas', () => {
  it('validates project, team, and LeetCode progress payloads', () => {
    const proj = createProjectSchema.safeParse({
      title: 'Bash Automation Project',
      courseName: 'Bash Script',
      teamSize: 2,
      resources: [{ title: 'Spec', url: 'https://github.com/iti/bash-spec' }],
    });
    expect(proj.success).toBe(true);

    const team = createProjectTeamSchema.safeParse({
      name: 'Team 01',
      memberIds: ['m1', 'm2'],
      leaderMemberId: 'm1',
    });
    expect(team.success).toBe(true);

    const lc = updateSlotProgressSchema.safeParse({
      slotStatus: 'SOLVED',
      solved: true,
      problemUrl: 'https://leetcode.com/problems/two-sum/',
      submissionUrl: 'https://leetcode.com/problems/two-sum/submissions/12345/',
    });
    expect(lc.success).toBe(true);

    const probProg = updateProblemProgressSchema.safeParse({
      status: 'SOLVED',
      leetcodeUrl: 'https://leetcode.com/problems/invert-binary-tree/',
      solutionUrl: 'https://github.com/student/solutions/blob/main/invert.py',
    });
    expect(probProg.success).toBe(true);
  });
});
