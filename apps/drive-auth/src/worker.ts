export interface Env {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  SEAL_KEY: string;
  APP_URL: string;
}

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const RETURN_ROUTE = '#/drive-signed-in';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE = 'https://oauth2.googleapis.com/revoke';
const SEAL_CONTEXT = new TextEncoder().encode('pcaa-drive-refresh-v1');
const STATE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

type Fetch = typeof fetch;

interface GoogleToken {
  access_token?: unknown;
  expires_in?: unknown;
  refresh_token?: unknown;
  error?: unknown;
}

function base64url(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function sealKey(env: Env): Promise<CryptoKey> {
  const raw = fromBase64url(env.SEAL_KEY);
  if (raw.byteLength !== 32) throw new Error('SEAL_KEY must be 32 bytes');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(env: Env, refreshToken: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: SEAL_CONTEXT },
    await sealKey(env),
    new TextEncoder().encode(refreshToken),
  );
  const out = new Uint8Array(iv.byteLength + cipher.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(cipher), iv.byteLength);
  return base64url(out);
}

export async function unseal(env: Env, sealed: string): Promise<string | null> {
  try {
    const bytes = fromBase64url(sealed);
    if (bytes.byteLength <= 12) return null;
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: SEAL_CONTEXT },
      await sealKey(env),
      bytes.slice(12),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

function appOrigin(env: Env): string {
  return new URL(env.APP_URL).origin;
}

function corsHeaders(env: Env): Record<string, string> {
  return {
    'access-control-allow-origin': appOrigin(env),
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(env: Env, status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(env),
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });
}

function backToApp(env: Env, params: Record<string, string>): Response {
  const query = new URLSearchParams(params).toString();
  return new Response(null, {
    status: 303,
    headers: {
      location: `${env.APP_URL}${RETURN_ROUTE}?${query}`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  });
}

async function google(fetchImpl: Fetch, url: string, form: Record<string, string>) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  const body = (await res.json().catch(() => ({}))) as GoogleToken;
  return { ok: res.ok, body };
}

function start(env: Env, url: URL): Response {
  const state = url.searchParams.get('state') ?? '';
  if (!STATE_PATTERN.test(state)) return new Response('Bad state', { status: 400 });
  const auth = new URL(GOOGLE_AUTH);
  auth.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/callback`,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'select_account consent',
    include_granted_scopes: 'true',
    state,
  }).toString();
  return new Response(null, {
    status: 302,
    headers: { location: auth.toString(), 'cache-control': 'no-store' },
  });
}

async function callback(env: Env, url: URL, fetchImpl: Fetch): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  if (!STATE_PATTERN.test(state)) return new Response('Bad state', { status: 400 });
  const denied = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  if (denied !== null || code === null) {
    console.info('dewidebug drive-auth callback without a code', { denied });
    return backToApp(env, { state, error: denied ?? 'no_code' });
  }
  const { ok, body } = await google(fetchImpl, GOOGLE_TOKEN, {
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: `${url.origin}/callback`,
    grant_type: 'authorization_code',
  });
  if (!ok || typeof body.access_token !== 'string') {
    console.warn('dewidebug drive-auth code exchange failed', { error: body.error });
    return backToApp(env, { state, error: 'exchange_failed' });
  }
  const params: Record<string, string> = {
    state,
    token: body.access_token,
    expires: String(typeof body.expires_in === 'number' ? body.expires_in : 3600),
  };
  if (typeof body.refresh_token === 'string') {
    params['sealed'] = await seal(env, body.refresh_token);
  }
  console.info('dewidebug drive-auth signed in', { keepsSignedIn: 'sealed' in params });
  return backToApp(env, params);
}

async function sealedFrom(env: Env, request: Request): Promise<string | null> {
  const body = (await request.json().catch(() => null)) as { sealed?: unknown } | null;
  return typeof body?.sealed === 'string' ? unseal(env, body.sealed) : null;
}

async function refresh(env: Env, request: Request, fetchImpl: Fetch): Promise<Response> {
  const refreshToken = await sealedFrom(env, request);
  if (refreshToken === null) return json(env, 401, { error: 'signed_out' });
  const { ok, body } = await google(fetchImpl, GOOGLE_TOKEN, {
    refresh_token: refreshToken,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    grant_type: 'refresh_token',
  });
  if (ok && typeof body.access_token === 'string') {
    return json(env, 200, {
      accessToken: body.access_token,
      expiresIn: typeof body.expires_in === 'number' ? body.expires_in : 3600,
    });
  }
  console.warn('dewidebug drive-auth refresh refused', { error: body.error });
  if (body.error === 'invalid_grant') return json(env, 401, { error: 'signed_out' });
  return json(env, 502, { error: 'google_unavailable' });
}

async function revoke(env: Env, request: Request, fetchImpl: Fetch): Promise<Response> {
  const refreshToken = await sealedFrom(env, request);
  if (refreshToken !== null) await google(fetchImpl, GOOGLE_REVOKE, { token: refreshToken });
  console.info('dewidebug drive-auth signed out', { hadKey: refreshToken !== null });
  return json(env, 200, { ok: true });
}

export async function handle(
  request: Request,
  env: Env,
  fetchImpl: Fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: corsHeaders(env) });
  if (request.method === 'POST' && request.headers.get('origin') !== appOrigin(env)) {
    return new Response('Forbidden', { status: 403 });
  }
  switch (route) {
    case 'GET /start':
      return start(env, url);
    case 'GET /callback':
      return callback(env, url, fetchImpl);
    case 'POST /refresh':
      return refresh(env, request, fetchImpl);
    case 'POST /revoke':
      return revoke(env, request, fetchImpl);
    default:
      return new Response('Not found', { status: 404 });
  }
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
};
