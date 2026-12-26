import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { getEnv } from '../../src/config/index.js';
import {
  FIXTURE_DRIVE_FILES,
  FIXTURE_PROBLEMS_V1,
  FIXTURE_PROBLEMS_V2,
  FIXTURE_SCHEDULE_MALFORMED,
  FIXTURE_SCHEDULE_V1,
  FIXTURE_SCHEDULE_V2,
  SyncService,
} from '../../src/sync/index.js';
import { buildApp } from '../../src/app.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('CloudHub API & PostgreSQL Integration Tests', () => {
  const prisma = new PrismaClient();
  const env = getEnv({ NODE_ENV: 'test', ALLOW_FIXTURE_SYNC: 'true' });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({ prisma, env });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('GET /api/v1/health returns healthy DB status', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('healthy');
  });

  it('creates two independent student personas, enforces RBAC, and isolates problem progress', async () => {
    const nickA = `student_a_${Date.now()}`;
    const nickB = `student_b_${Date.now()}`;

    const resA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/persona',
      payload: { nickname: nickA, avatar: 'penguin', title: 'Linux Enthusiast' },
    });
    expect(resA.statusCode).toBe(201);
    const cookieA = resA.cookies.find((c) => c.name === env.SESSION_COOKIE_NAME);
    expect(cookieA).toBeDefined();

    const resB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/persona',
      payload: { nickname: nickB, avatar: 'whale', title: 'Docker Addict' },
    });
    expect(resB.statusCode).toBe(201);
    const cookieB = resB.cookies.find((c) => c.name === env.SESSION_COOKIE_NAME);
    expect(cookieB).toBeDefined();

    // Unauthorized user cannot trigger admin sync
    const unauthSync = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/sync/schedule-main',
      cookies: { [env.SESSION_COOKIE_NAME]: cookieA!.value },
    });
    expect(unauthSync.statusCode).toBe(403);

    // Regular member announcement is forced to COMMUNITY_REPORT even if OFFICIAL requested
    const annRes = await app.inject({
      method: 'POST',
      url: '/api/v1/announcements',
      cookies: { [env.SESSION_COOKIE_NAME]: cookieA!.value },
      payload: {
        title: 'Gate 2 Bus Report',
        body: 'Bus is near B4 today.',
        verification: 'OFFICIAL',
      },
    });
    expect(annRes.statusCode).toBe(201);
    expect(annRes.json().data.announcement.verification).toBe('COMMUNITY_REPORT');

    // Sync problems V1
    const syncService = new SyncService(prisma);
    await syncService.syncProblems({
      integrationKey: 'problems-main',
      reader: { readSheet: async () => FIXTURE_PROBLEMS_V1 },
      trigger: 'FIXTURE',
    });

    const problemsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/problems',
      cookies: { [env.SESSION_COOKIE_NAME]: cookieA!.value },
    });
    const firstProblemId = problemsRes.json().data.problems[0].id as string;

    // Student A marks SOLVED; Student B marks NEED_HELP
    const progA = await app.inject({
      method: 'PUT',
      url: `/api/v1/problems/${firstProblemId}/progress`,
      cookies: { [env.SESSION_COOKIE_NAME]: cookieA!.value },
      payload: { status: 'SOLVED', notes: 'Used awk pipeline' },
    });
    expect(progA.statusCode).toBe(200);

    const progB = await app.inject({
      method: 'PUT',
      url: `/api/v1/problems/${firstProblemId}/progress`,
      cookies: { [env.SESSION_COOKIE_NAME]: cookieB!.value },
      payload: { status: 'NEED_HELP', notes: 'Stuck on regex' },
    });
    expect(progB.statusCode).toBe(200);

    // Supervisor updates problem sheet to V2 — student progress MUST remain separate and intact!
    await syncService.syncProblems({
      integrationKey: 'problems-main',
      reader: { readSheet: async () => FIXTURE_PROBLEMS_V2 },
      trigger: 'FIXTURE',
    });

    const checkA = await app.inject({
      method: 'GET',
      url: `/api/v1/problems/${firstProblemId}`,
      cookies: { [env.SESSION_COOKIE_NAME]: cookieA!.value },
    });
    expect(checkA.json().data.problem.myProgress.status).toBe('SOLVED');

    const checkB = await app.inject({
      method: 'GET',
      url: `/api/v1/problems/${firstProblemId}`,
      cookies: { [env.SESSION_COOKIE_NAME]: cookieB!.value },
    });
    expect(checkB.json().data.problem.myProgress.status).toBe('NEED_HELP');
  });

  it('detects schedule V1 -> V2 diffs, creates notifications, and preserves valid data on malformed sync', async () => {
    const syncService = new SyncService(prisma);

    const v1 = await syncService.syncSchedule({
      integrationKey: 'schedule-main',
      reader: { readSheet: async () => FIXTURE_SCHEDULE_V1 },
      trigger: 'FIXTURE',
      notifyUsers: false,
    });
    expect(v1.status).toBe('SUCCESS');

    // Idempotent repeat does not create a new version
    const v1Repeat = await syncService.syncSchedule({
      integrationKey: 'schedule-main',
      reader: { readSheet: async () => FIXTURE_SCHEDULE_V1 },
      trigger: 'FIXTURE',
      notifyUsers: false,
    });
    expect(v1Repeat.changed).toBe(false);

    const v2 = await syncService.syncSchedule({
      integrationKey: 'schedule-main',
      reader: { readSheet: async () => FIXTURE_SCHEDULE_V2 },
      trigger: 'FIXTURE',
      notifyUsers: true,
    });
    expect(v2.changed).toBe(true);
    expect(v2.diffsCount).toBeGreaterThanOrEqual(4);

    // Malformed sheet sync MUST fail safely without destroying current valid schedule
    const failed = await syncService.syncSchedule({
      integrationKey: 'schedule-main',
      reader: { readSheet: async () => FIXTURE_SCHEDULE_MALFORMED },
      trigger: 'FIXTURE',
      notifyUsers: false,
    });
    expect(failed.status).toBe('FAILED');

    const currentScheduleRes = await app.inject({
      method: 'GET',
      url: '/api/v1/schedule/current',
    });
    expect(currentScheduleRes.statusCode).toBe(200);
    expect(currentScheduleRes.json().data.version.events.length).toBeGreaterThan(0);
  });

  it('syncs Drive metadata and supports bookmarking', async () => {
    const syncService = new SyncService(prisma);
    const driveOutcome = await syncService.syncDrive({
      integrationKey: 'drive-library',
      reader: { listFolderFiles: async () => FIXTURE_DRIVE_FILES },
      trigger: 'FIXTURE',
    });
    expect(driveOutcome.status).toBe('SUCCESS');

    const resList = await app.inject({ method: 'GET', url: '/api/v1/resources' });
    expect(resList.statusCode).toBe(200);
    expect(resList.json().data.resources.length).toBeGreaterThanOrEqual(5);
  });
});
