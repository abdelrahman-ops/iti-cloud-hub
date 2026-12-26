import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load root .env if present (works when invoked from root or apps/*)
const candidatePaths = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../.env'),
];
for (const p of candidatePaths) {
  if (existsSync(p)) {
    loadDotenv({ path: p, override: false });
    break;
  }
}

const boolString = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  API_INTERNAL_URL: z.string().default('http://localhost:4000'),

  SESSION_SECRET: z.string().min(16).default('cloudhub-dev-fallback-secret-change-me'),
  SESSION_COOKIE_NAME: z.string().default('cloudhub_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SESSION_COOKIE_SECURE: boolString,
  ADMIN_BOOTSTRAP_SECRET: z.string().optional().default(''),

  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3001,http://127.0.0.1:3001')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),

  GOOGLE_AUTH_MODE: z
    .enum(['service_account', 'oauth2', 'api_key', 'public_csv', 'none'])
    .default('public_csv'),
  GOOGLE_API_KEY: z.string().optional().default(''),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional().default(''),
  GOOGLE_SERVICE_ACCOUNT_KEY_FILE: z.string().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REFRESH_TOKEN: z.string().optional().default(''),

  GOOGLE_SCHEDULE_SHEET_ID: z
    .string()
    .optional()
    .default('1OFy4w1f_FMhJKqr5JF5mQQUZUlUAASWt9GkQqztP4vs'),
  GOOGLE_SCHEDULE_SHEET_GID: z.string().optional().default('683809958'),
  GOOGLE_SCHEDULE_SHEET_TAB: z.string().optional().default(''),
  GOOGLE_PROBLEMS_SHEET_ID: z
    .string()
    .optional()
    .default('17R0KEQB9E54bQvfF3RHyz7nCfIKLT39mXrJrWA5h4So'),
  GOOGLE_PROBLEMS_SHEET_GID: z.string().optional().default('2024562710,1575318058'),
  GOOGLE_PROBLEMS_SHEET_TAB: z.string().optional().default(''),
  GOOGLE_DRIVE_FOLDER_ID: z
    .string()
    .optional()
    .default('1TGoKnQxGAXVnzE0Yqheh4Kek3yqzxyUN'),

  SYNC_TIMEZONE: z.string().default('Africa/Cairo'),
  SCHEDULE_SYNC_PEAK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  SCHEDULE_SYNC_NORMAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  PROBLEMS_SYNC_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  DRIVE_SYNC_MINUTES: z.coerce.number().int().min(1).max(1440).default(120),
  REMINDER_CHECK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  ALLOW_FIXTURE_SYNC: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === 'true' || v === '1'),

  // Web Push (VAPID) — optional; missing keys disable push gracefully while keeping in-app notifications active.
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default(''),

  // Environment separation & Cron
  APP_ENV: z.enum(['local', 'preview', 'production']).optional().default('local'),
  DIRECT_URL: z.string().optional().default(''),
  CRON_SECRET: z.string().optional().default(''),
  PRODUCTION_DB_HOST: z.string().optional().default(''),

  // Cloudinary Centralized Media & Document Storage
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnvironmentSafety(env: AppEnv): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (env.APP_ENV === 'production' || env.NODE_ENV === 'production') {
    if (env.SESSION_SECRET.includes('change-me') || env.SESSION_SECRET.length < 32) {
      errors.push('SESSION_SECRET must be a strong 32+ character secret in production.');
    }
  }
  if (env.APP_ENV === 'preview' && env.PRODUCTION_DB_HOST) {
    try {
      const dbHost = new URL(env.DATABASE_URL).hostname;
      if (dbHost === env.PRODUCTION_DB_HOST) {
        errors.push('Preview environment DATABASE_URL must not point to PRODUCTION_DB_HOST.');
      }
    } catch {
      errors.push('DATABASE_URL is not a valid PostgreSQL URL.');
    }
  }
  return { ok: errors.length === 0, errors };
}

let cachedEnv: AppEnv | null = null;

export function getEnv(overrides?: Partial<Record<string, string | undefined>>): AppEnv {
  if (overrides) {
    return envSchema.parse({ ...process.env, ...overrides });
  }
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}

export function getGoogleAuthStatus(env: AppEnv) {
  if (env.GOOGLE_AUTH_MODE === 'service_account') {
    const configured = Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON || env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE);
    return {
      mode: 'service_account' as const,
      configured,
      reason: configured ? null : 'GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_KEY_FILE is missing.',
    };
  }
  if (env.GOOGLE_AUTH_MODE === 'oauth2') {
    const configured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
    return {
      mode: 'oauth2' as const,
      configured,
      reason: configured
        ? null
        : 'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN are required for oauth2 mode.',
    };
  }
  if (env.GOOGLE_AUTH_MODE === 'api_key') {
    const configured = Boolean(env.GOOGLE_API_KEY);
    return {
      mode: 'api_key' as const,
      configured,
      reason: configured ? null : 'GOOGLE_API_KEY is missing.',
    };
  }
  if (env.GOOGLE_AUTH_MODE === 'public_csv') {
    return {
      mode: 'public_csv' as const,
      configured: true,
      reason:
        'Using read-only CSV export for link-shared ITI Google Sheets and embedded Drive view. Switch to api_key/service_account/oauth2 for private files.',
    };
  }
  return {
    mode: 'none' as const,
    configured: false,
    reason: 'GOOGLE_AUTH_MODE is set to "none". Configure credentials or public_csv mode to enable Google sync.',
  };
}

export interface VapidStatus {
  configured: boolean;
  publicKey: string | null;
  subject: string | null;
  reason: string | null;
}

export function getVapidStatus(env: AppEnv): VapidStatus {
  const publicKey = env.VAPID_PUBLIC_KEY.trim();
  const privateKey = env.VAPID_PRIVATE_KEY.trim();
  const subject = env.VAPID_SUBJECT.trim();

  if (!publicKey && !privateKey) {
    return {
      configured: false,
      publicKey: null,
      subject: null,
      reason: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set. In-app notifications remain active.',
    };
  }
  if (!publicKey || !privateKey) {
    return {
      configured: false,
      publicKey: null,
      subject: null,
      reason: 'Both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured together.',
    };
  }
  if (!subject || (!subject.startsWith('mailto:') && !subject.startsWith('https://'))) {
    return {
      configured: false,
      publicKey: null,
      subject: null,
      reason: 'VAPID_SUBJECT must start with "mailto:" or "https://".',
    };
  }
  return {
    configured: true,
    publicKey,
    subject,
    reason: null,
  };
}

export interface CloudinaryStatus {
  configured: boolean;
  cloudName: string | null;
  apiKey: string | null;
  reason: string | null;
}

export function getCloudinaryStatus(env: AppEnv): CloudinaryStatus {
  const cloudName = env.CLOUDINARY_CLOUD_NAME.trim();
  const apiKey = env.CLOUDINARY_API_KEY.trim();
  const apiSecret = env.CLOUDINARY_API_SECRET.trim();

  if (!cloudName && !apiKey && !apiSecret) {
    return {
      configured: false,
      cloudName: null,
      apiKey: null,
      reason: 'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are not configured.',
    };
  }
  if (!cloudName || !apiKey || !apiSecret) {
    return {
      configured: false,
      cloudName: null,
      apiKey: null,
      reason: 'All three Cloudinary variables (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) must be set together.',
    };
  }
  return {
    configured: true,
    cloudName,
    apiKey,
    reason: null,
  };
}
