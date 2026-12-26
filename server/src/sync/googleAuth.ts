import { google } from 'googleapis';
import { readFileSync } from 'node:fs';
import { getGoogleAuthStatus, type AppEnv } from '../config/index.js';
import { MissingCredentialsError } from './types.js';

export const READONLY_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
];

export type GoogleAuthClient =
  | InstanceType<typeof google.auth.JWT>
  | InstanceType<typeof google.auth.OAuth2>;

export function createGoogleAuthClient(env: AppEnv): GoogleAuthClient {
  const status = getGoogleAuthStatus(env);
  if (!status.configured) {
    throw new MissingCredentialsError(
      status.reason ?? 'Google API credentials are not configured.',
    );
  }

  if (env.GOOGLE_AUTH_MODE === 'service_account') {
    let rawJson = env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (!rawJson && env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE) {
      rawJson = readFileSync(env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE, 'utf8');
    }
    if (!rawJson) {
      throw new MissingCredentialsError('Service account credentials JSON is empty.');
    }
    let parsed: { client_email?: string; private_key?: string };
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new MissingCredentialsError('Service account JSON could not be parsed.');
    }
    if (!parsed.client_email || !parsed.private_key) {
      throw new MissingCredentialsError(
        'Service account JSON is missing client_email or private_key.',
      );
    }
    return new google.auth.JWT({
      email: parsed.client_email,
      key: parsed.private_key.replace(/\\n/g, '\n'),
      scopes: READONLY_GOOGLE_SCOPES,
    });
  }

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
  );
  oauth2Client.setCredentials({
    refresh_token: env.GOOGLE_REFRESH_TOKEN,
  });
  return oauth2Client;
}
