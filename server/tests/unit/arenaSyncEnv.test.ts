import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { getEnv, validateEnvironmentSafety } from '../../src/config/index.js';
import { isWeeklyTabTitle } from '../../src/sync/sheetsClient.js';
import { buildApp } from '../../src/app.js';

describe('Dynamic Weekly Tab Discovery', () => {
  it('matches Week 1, Week 2, and future weekly tab naming conventions', () => {
    expect(isWeeklyTabTitle('Week 1')).toBe(true);
    expect(isWeeklyTabTitle('Week 2')).toBe(true);
    expect(isWeeklyTabTitle('Week 12')).toBe(true);
    expect(isWeeklyTabTitle('W3 - Graphs')).toBe(true);
    expect(isWeeklyTabTitle('wk-04')).toBe(true);
    expect(isWeeklyTabTitle('Roster')).toBe(false);
    expect(isWeeklyTabTitle('Instructions')).toBe(false);
  });
});

describe('Environment Separation & Safety Validation', () => {
  it('rejects weak SESSION_SECRET in production and preview pointing to production DB host', () => {
    const prodWeak = getEnv({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      DATABASE_URL: 'postgresql://u:p@prod.db:5432/db',
      SESSION_SECRET: 'change-me-short-16ch',
    });
    const resWeak = validateEnvironmentSafety(prodWeak);
    expect(resWeak.ok).toBe(false);
    expect(resWeak.errors[0]).toContain('SESSION_SECRET');

    const previewTargetingProd = getEnv({
      NODE_ENV: 'production',
      APP_ENV: 'preview',
      DATABASE_URL: 'postgresql://u:p@prod.supabase.co:6543/postgres',
      PRODUCTION_DB_HOST: 'prod.supabase.co',
      SESSION_SECRET: 'super-strong-preview-secret-at-least-32-chars',
    });
    const resLeak = validateEnvironmentSafety(previewTargetingProd);
    expect(resLeak.ok).toBe(false);
    expect(resLeak.errors[0]).toContain('PRODUCTION_DB_HOST');

    const previewIsolated = getEnv({
      NODE_ENV: 'production',
      APP_ENV: 'preview',
      DATABASE_URL: 'postgresql://u:p@staging.supabase.co:6543/postgres',
      PRODUCTION_DB_HOST: 'prod.supabase.co',
      SESSION_SECRET: 'super-strong-preview-secret-at-least-32-chars',
    });
    expect(validateEnvironmentSafety(previewIsolated).ok).toBe(true);
  });
});

describe('Vercel Cron Push Outbox Authorization', () => {
  it('rejects unauthorized requests and accepts valid Bearer CRON_SECRET', async () => {
    const mockPrisma = {
      session: { findUnique: vi.fn(async () => null) },
      pushDeliveryJob: {
        findMany: vi.fn(async () => []),
      },
    } as unknown as PrismaClient;

    const env = getEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cloudhub',
      SESSION_SECRET: 'test-secret-that-is-long-enough-12345',
      CRON_SECRET: 'cron-secret-123456',
    });

    const app = await buildApp({ prisma: mockPrisma, env });

    const unauth = await app.inject({
      method: 'GET',
      url: '/api/v1/cron/push-deliveries',
    });
    expect(unauth.statusCode).toBe(401);

    const wrong = await app.inject({
      method: 'GET',
      url: '/api/v1/cron/push-deliveries',
      headers: { authorization: 'Bearer wrong-secret' },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/cron/push-deliveries',
      headers: { authorization: 'Bearer cron-secret-123456' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().ok).toBe(true);

    await app.close();
  });
});

import { parseRotationSheet } from '../../src/sync/rotationSheetParser.js';
import { exportProblemToGoogleSheet } from '../../src/sync/sheetsWriter.js';

describe('Solved-Status Parser Regression (Week 1 & 2 Format)', () => {
  it('maps multiple booleans per student accurately and preserves blank cells as null', () => {
    const rows = [
      ['', '', '', 'Abdelrahman', 'Ahmed\nMaher', 'Mahmoud', 'Video Link'],
      ['Thu, 10 Dec', 'Ammar', 'Palindrome Linked List', 'TRUE', 'FALSE', '', 'https://youtu.be/abc12345678'],
      ['', 'Ismail', 'Middle of the Linked List', 'TRUE', 'TRUE', 'FALSE', ''],
      ['Fri, 11 Dec', 'M. Mostafa', 'https://leetcode.com/problems/two-sum/', 'FALSE', 'TRUE', 'TRUE', ''],
    ];
    const parsed = parseRotationSheet(rows, '17R0KEQB9E54bQvfF3RHyz7nCfIKLT39mXrJrWA5h4So', 2026);
    expect(parsed.studentNames).toEqual(['Abdelrahman', 'Ahmed Maher', 'Mahmoud']);
    expect(parsed.entries).toHaveLength(3);
    // Abdelrahman: true, true, false
    expect(parsed.entries[0].solves['Abdelrahman']).toBe(true);
    expect(parsed.entries[1].solves['Abdelrahman']).toBe(true);
    expect(parsed.entries[2].solves['Abdelrahman']).toBe(false);
    // Blank cell for Mahmoud on row 1 stays null, never false
    expect(parsed.entries[0].solves['Mahmoud']).toBeNull();
  });
});

describe('Home Timetable Date Filtering (No Stale OOP/DSA Leak)', () => {
  it('filters todayEvents by eventDate rather than weekday name alone', async () => {
    const todayCairo = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Africa/Cairo',
    }).format(new Date());
    const todayDayName = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: 'Africa/Cairo',
    }).format(new Date());

    const mockPrisma = {
      session: { findUnique: vi.fn(async () => null) },
      scheduleVersion: {
        findFirst: vi.fn(async () => ({
          id: 'sv-1',
          versionNumber: 1,
          weekLabel: 'Oct–Jun',
          createdAt: new Date(),
          events: [
            {
              id: 'old-oop',
              title: 'OOP',
              dayOfWeek: todayDayName,
              eventDate: '2025-12-01',
              startTime: '09:00',
              endTime: '12:00',
              isCancelled: false,
            },
            {
              id: 'future-python',
              title: 'Python Lab',
              dayOfWeek: 'Sunday',
              eventDate: '2099-01-01',
              startTime: '09:00',
              endTime: '12:00',
              isCancelled: false,
            },
          ],
        })),
      },
      exam: { findMany: vi.fn(async () => []) },
      announcement: { findMany: vi.fn(async () => []) },
      resource: { findMany: vi.fn(async () => []) },
      problem: { count: vi.fn(async () => 0) },
      externalIntegration: { findMany: vi.fn(async () => []) },
      scheduleDiff: { findMany: vi.fn(async () => []) },
    } as unknown as PrismaClient;

    const env = getEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cloudhub',
      SESSION_SECRET: 'test-secret-that-is-long-enough-12345',
    });

    const app = await buildApp({ prisma: mockPrisma, env });
    const res = await app.inject({ method: 'GET', url: '/api/v1/home' });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.todayDate).not.toBe('2025-12-01');
    // Old OOP from 2025-12-01 must NOT appear in todayEvents even though weekday matches!
    expect(data.todayEvents.some((e: { id: string }) => e.id === 'old-oop')).toBe(false);
    // nextClass should pick the upcoming future event (2099-01-01), NOT old OOP!
    expect(data.nextClass?.id).toBe('future-python');
    expect(todayCairo).toBeTruthy();

    await app.close();
  });
});

describe('Bidirectional Sheets Export Fallback', () => {
  it('returns AWAITING_WRITE_CREDENTIALS in public_csv mode without throwing', async () => {
    const env = getEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/cloudhub',
      SESSION_SECRET: 'test-secret-that-is-long-enough-12345',
      GOOGLE_AUTH_MODE: 'public_csv',
    });
    const res = await exportProblemToGoogleSheet(env, {
      dateLabel: '2026-12-26',
      presenterName: 'Abdelrahman',
      problemTitleOrUrl: 'https://leetcode.com/problems/lru-cache/',
    });
    expect(res.exported).toBe(false);
    expect(res.status).toBe('AWAITING_WRITE_CREDENTIALS');
  });
});
