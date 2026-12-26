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
