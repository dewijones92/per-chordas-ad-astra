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

const SEALED_STORAGE_KEY = 'pcaa.drive.sealed.v1';
const SIGN_IN_STORAGE_KEY = 'pcaa.drive.signin.v1';
export const DRIVE_SIGNED_IN_ROUTE = '#/drive-signed-in';

const PendingSignIn = z.object({ state: z.string(), returnTo: z.string() });
const Refreshed = z.object({ accessToken: z.string().min(1), expiresIn: z.number() });

export function readSealedKey(): string | null {
  try {
    return localStorage.getItem(SEALED_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeSealedKey(sealed: string | null): void {
  try {
    if (sealed === null) localStorage.removeItem(SEALED_STORAGE_KEY);
    else localStorage.setItem(SEALED_STORAGE_KEY, sealed);
  } catch {
    return;
  }
}

function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function beginDriveSignIn(
  authUrl: string,
  returnTo: string,
  navigate: (url: string) => void = (url) => {
    window.location.assign(url);
  },
): void {
  const state = randomState();
  try {
    sessionStorage.setItem(SIGN_IN_STORAGE_KEY, JSON.stringify({ state, returnTo }));
  } catch {
    return;
  }
  console.info('dewidebug drive sign-in: off to Google through the helper', { returnTo });
  navigate(`${authUrl}/start?state=${state}`);
}

export type DriveSignInReturn =
  | {
      kind: 'signed-in';
      accessToken: string;
      expiresInSec: number;
      sealed: string | null;
      returnTo: string;
    }
  | { kind: 'failed'; reason: string; returnTo: string };

export function takeDriveSignInReturn(hash: string): DriveSignInReturn | null {
  if (!hash.startsWith(DRIVE_SIGNED_IN_ROUTE)) return null;
  const params = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
  let pending: z.infer<typeof PendingSignIn> | null;
  try {
    const parsed = PendingSignIn.safeParse(
      JSON.parse(sessionStorage.getItem(SIGN_IN_STORAGE_KEY) ?? 'null'),
    );
    pending = parsed.success ? parsed.data : null;
    sessionStorage.removeItem(SIGN_IN_STORAGE_KEY);
  } catch {
    pending = null;
  }
  const returnTo = pending?.returnTo ?? '#/';
  if (pending?.state !== params.get('state')) {
    console.warn('dewidebug drive sign-in: a return this tab did not start, ignored', {
      started: pending !== null,
    });
    return { kind: 'failed', reason: 'sign-in was not started here', returnTo };
  }
  const accessToken = params.get('token');
  const error = params.get('error');
  if (accessToken === null || error !== null) {
    return { kind: 'failed', reason: error ?? 'no pass from Google', returnTo };
  }
  const expires = Number(params.get('expires'));
  return {
    kind: 'signed-in',
    accessToken,
    expiresInSec: Number.isFinite(expires) && expires > 0 ? expires : 3600,
    sealed: params.get('sealed'),
    returnTo,
  };
}

export async function refreshDriveToken(
  authUrl: string,
  sealed: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ accessToken: string; expiresInSec: number }> {
  const res = await fetchImpl(`${authUrl}/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sealed }),
  });
  if (res.status === 401) throw new AuthExpiredError('Google Drive sign-in expired');
  if (!res.ok) throw new Error(`Google sign-in helper unavailable (${String(res.status)})`);
  const parsed = Refreshed.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new Error('Google sign-in helper sent an odd reply');
  return { accessToken: parsed.data.accessToken, expiresInSec: parsed.data.expiresIn };
}

export async function revokeSealedKey(
  authUrl: string,
  sealed: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  try {
    await fetchImpl(`${authUrl}/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sealed }),
    });
  } catch (error) {
    console.warn('dewidebug drive sign-out: the helper could not revoke the key', {
      error: String(error),
    });
  }
}

export function revokeDriveToken(token: string | null): void {
  writeCachedToken(null);
  writeCachedDriveAccount(null);
  if (!token) return;
  const oauth2 = googleOAuth2();
  if (oauth2) oauth2.revoke(token);
}
