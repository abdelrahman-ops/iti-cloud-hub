import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PrismaClient, UserRole } from '@prisma/client';
import type { AppEnv } from '../config/index.js';

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function generateRecoveryCode(): string {
  const part1 = randomBytes(3).toString('hex').toUpperCase();
  const part2 = randomBytes(3).toString('hex').toUpperCase();
  const part3 = randomBytes(3).toString('hex').toUpperCase();
  return `CLOUD-${part1}-${part2}-${part3}`;
}

export async function createUserSession(
  prisma: PrismaClient,
  userId: string,
  env: AppEnv,
  userAgent?: string,
) {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      userAgent: userAgent?.slice(0, 250) ?? null,
    },
  });

  return { rawToken, expiresAt };
}

export function setSessionCookie(
  reply: FastifyReply,
  rawToken: string,
  expiresAt: Date,
  env: AppEnv,
) {
  reply.setCookie(env.SESSION_COOKIE_NAME, rawToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.SESSION_COOKIE_SECURE || env.NODE_ENV === 'production',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, env: AppEnv) {
  reply.clearCookie(env.SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.SESSION_COOKIE_SECURE || env.NODE_ENV === 'production',
  });
}

export const STAFF_ROLES: UserRole[] = [
  'MODERATOR',
  'TRACK_LEADER',
  'SUPERVISOR',
  'ADMIN',
];

export const PROJECT_MANAGER_ROLES: UserRole[] = [
  'TRACK_LEADER',
  'SUPERVISOR',
  'ADMIN',
];

export function hasRole(userRole: UserRole, allowed: UserRole[]): boolean {
  return allowed.includes(userRole);
}

export function isStaffRole(userRole?: UserRole | string | null): boolean {
  return Boolean(userRole && STAFF_ROLES.includes(userRole as UserRole));
}

export async function unlockAchievement(
  prisma: PrismaClient,
  userId: string,
  code: string,
) {
  await prisma.userAchievement.upsert({
    where: { userId_code: { userId, code } },
    update: {},
    create: { userId, code },
  });
}

export function requireAuth(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!request.user) {
    reply.status(401).send({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Create or restore your CloudHub persona to perform this action.',
      },
    });
    return false;
  }
  if (request.user.role === 'VISITOR') {
    reply.status(403).send({
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'Visitor accounts have read-only access.',
      },
    });
    return false;
  }
  return true;
}

export function requireRole(
  request: FastifyRequest,
  reply: FastifyReply,
  allowed: UserRole[],
): boolean {
  if (!requireAuth(request, reply)) return false;
  // Automatically treat TRACK_LEADER and SUPERVISOR as satisfying MODERATOR-level checks
  const expanded = new Set<UserRole>(allowed);
  if (expanded.has('MODERATOR')) {
    expanded.add('TRACK_LEADER');
    expanded.add('SUPERVISOR');
  }
  if (!request.user || !expanded.has(request.user.role)) {
    reply.status(403).send({
      ok: false,
      error: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this operation.',
      },
    });
    return false;
  }
  return true;
}

/**
 * Authorized users for manual Problem-Solving Schedule synchronization:
 * - Admin (role ADMIN)
 * - Track Leader (role TRACK_LEADER, or verified linked CohortMember with leadershipRole TRACK_LEADER)
 * - Supervisor Ahmed Maher (role SUPERVISOR, or verified linked CohortMember with leadershipRole SUPERVISOR)
 * - Leader Mahmoud (role MODERATOR, or verified linked CohortMember with leadershipRole LEADER)
 * Never authorizes based on unverified display name strings!
 */
export async function requireProblemSyncAuth(
  request: FastifyRequest,
  reply: FastifyReply,
  prisma: PrismaClient,
): Promise<boolean> {
  if (!requireAuth(request, reply)) return false;
  const user = request.user!;
  if (hasRole(user.role, STAFF_ROLES)) {
    return true;
  }
  if (user.rosterMemberId) {
    const member = await prisma.cohortMember.findUnique({
      where: { id: user.rosterMemberId },
      select: { leadershipRole: true, isActive: true },
    });
    if (
      member &&
      ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER', 'LEADER'].includes(member.leadershipRole)
    ) {
      return true;
    }
  }
  reply.status(403).send({
    ok: false,
    error: {
      code: 'FORBIDDEN',
      message:
        'Only Admin, Track Leader, Supervisor, or authorized Leaders can trigger problem-solving synchronization.',
    },
  });
  return false;
}

/**
 * Authorized users for Project creation & Project Team formation:
 * - Admin (ADMIN)
 * - Supervisor (SUPERVISOR or verified linked CohortMember with leadershipRole SUPERVISOR)
 * - Track Leader (TRACK_LEADER or verified linked CohortMember with leadershipRole TRACK_LEADER)
 */
export async function requireProjectManagerAuth(
  request: FastifyRequest,
  reply: FastifyReply,
  prisma: PrismaClient,
): Promise<boolean> {
  if (!requireAuth(request, reply)) return false;
  const user = request.user!;
  if (hasRole(user.role, PROJECT_MANAGER_ROLES)) {
    return true;
  }
  if (user.rosterMemberId) {
    const member = await prisma.cohortMember.findUnique({
      where: { id: user.rosterMemberId },
      select: { leadershipRole: true, isActive: true },
    });
    if (
      member &&
      ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'].includes(member.leadershipRole)
    ) {
      return true;
    }
  }
  reply.status(403).send({
    ok: false,
    error: {
      code: 'FORBIDDEN',
      message:
        'Only Admin, Supervisor, or Track Leader may create projects or manage project teams.',
    },
  });
  return false;
}

function slugifyCourseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Checks whether a user is assigned as a COURSE_INSTRUCTOR for the given course.
 */
export async function isCourseInstructorForCourse(
  prisma: PrismaClient,
  user: { id: string; role: string },
  courseName?: string | null,
): Promise<boolean> {
  if (!courseName?.trim()) return false;
  if (user.role !== 'COURSE_INSTRUCTOR') return false;
  const slug = slugifyCourseName(courseName);
  const assignment = await prisma.courseInstructorAssignment.findUnique({
    where: { userId_courseSlug: { userId: user.id, courseSlug: slug } },
  });
  return Boolean(assignment);
}

/**
 * Authorizes task management (edit, share, review) based on DB ownership,
 * platform/track roles, or database-backed course instructor assignment.
 */
export async function canManageTaskRecord(
  prisma: PrismaClient,
  user: { id: string; role: string },
  task: { ownerId: string; courseName?: string | null },
): Promise<boolean> {
  if (task.ownerId === user.id) return true;
  if (hasRole(user.role as UserRole, ['ADMIN', 'SUPERVISOR', 'TRACK_LEADER'])) return true;
  if (await isCourseInstructorForCourse(prisma, user, task.courseName)) return true;
  return false;
}
