import { z } from 'zod';
import { AuthExpiredError } from '../api/errors.ts';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const TOKEN_STORAGE_KEY = 'pcaa.drive.token.v1';
const ACCOUNT_STORAGE_KEY = 'pcaa.drive.account.v1';
const EXPIRY_MARGIN_MS = 60_000;

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken(config?: { prompt?: string }): void;
}

interface GisOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }): GisTokenClient;
  revoke(token: string, done?: () => void): void;
}

interface GoogleGlobal {
  accounts?: {
    oauth2?: GisOAuth2;
  };
}

const CachedToken = z.object({
  accessToken: z.string().min(1),
  expiresAt: z.number(),
});

const CachedAccount = z.object({
  email: z.string().nullable(),
  displayName: z.string().nullable(),
});

export interface DriveAccount {
  email: string | null;
  displayName: string | null;
}

const DriveAbout = z.object({
  user: z
    .object({
      displayName: z.string().optional(),
      emailAddress: z.string().optional(),
    })
    .optional(),
});

let gisLoadPromise: Promise<GisOAuth2> | null = null;

function googleOAuth2(): GisOAuth2 | null {
  const g = (globalThis as { google?: GoogleGlobal }).google;
  return g?.accounts?.oauth2 ?? null;
}

export function loadGisOAuth2(): Promise<GisOAuth2> {
  const existing = googleOAuth2();
  if (existing) return Promise.resolve(existing);
  gisLoadPromise ??= new Promise<GisOAuth2>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const oauth2 = googleOAuth2();
      if (oauth2) resolve(oauth2);
      else {
        gisLoadPromise = null;
        reject(new Error('Google sign-in script did not initialise'));
      }
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google sign-in script'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

export function readCachedDriveAccount(): DriveAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = CachedAccount.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeCachedDriveAccount(account: DriveAccount | null): void {
  try {
    if (account === null) localStorage.removeItem(ACCOUNT_STORAGE_KEY);
    else localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
  } catch {
    return;
  }
}

const COPIED_STORAGE_PREFIX = 'pcaa.drive.copied.v1:';

const copiedKey = (account: DriveAccount): string =>
  `${COPIED_STORAGE_PREFIX}${account.email ?? 'unknown'}`;

export function readDriveCopied(account: DriveAccount): boolean {
  try {
    return localStorage.getItem(copiedKey(account)) !== null;
  } catch {
    return false;
  }
}

export function writeDriveCopied(account: DriveAccount, copied: boolean): void {
  try {
    if (copied) localStorage.setItem(copiedKey(account), new Date().toISOString());
    else localStorage.removeItem(copiedKey(account));
  } catch {
    return;
  }
}

export function readCachedToken(now = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = CachedToken.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.expiresAt <= now + EXPIRY_MARGIN_MS) return null;
    return parsed.data.accessToken;
  } catch {
    return null;
  }
}

export function writeCachedToken(
  token: string | null,
  expiresInSec = 3600,
  now = Date.now(),
): void {
  try {
    if (token === null) sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    else {
      sessionStorage.setItem(
        TOKEN_STORAGE_KEY,
        JSON.stringify({ accessToken: token, expiresAt: now + expiresInSec * 1000 }),
      );
    }
  } catch {
    return;
  }
}

export async function fetchDriveAccount(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DriveAccount> {
  const res = await fetchImpl(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)',
    {
      headers: { authorization: `Bearer ${accessToken}` },
    },
  );
  if (res.status === 401) throw new AuthExpiredError('Google Drive sign-in expired');
  if (!res.ok) return { email: null, displayName: null };
  const parsed = DriveAbout.safeParse(await res.json().catch(() => null));
  if (!parsed.success) return { email: null, displayName: null };
  return {
    email: parsed.data.user?.emailAddress ?? null,
    displayName: parsed.data.user?.displayName ?? null,
  };
}

export async function requestDriveToken(
  clientId: string,
  interactive: boolean,
): Promise<{ accessToken: string; expiresInSec: number }> {
  const oauth2 = await loadGisOAuth2();
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description ?? response.error));
          return;
        }
        if (!response.access_token) {
          reject(new Error('Google did not return an access token'));
          return;
        }
        resolve({
          accessToken: response.access_token,
          expiresInSec: response.expires_in ?? 3600,
        });
      },
      error_callback: (error) => {
        reject(new Error(error.message ?? error.type ?? 'Google sign-in was cancelled'));
      },
    });
    client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
  });
}

export function revokeDriveToken(token: string | null): void {
  writeCachedToken(null);
  writeCachedDriveAccount(null);
  if (!token) return;
  const oauth2 = googleOAuth2();
  if (oauth2) oauth2.revoke(token);
}
