import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIVE_SCOPE, handle, RETURN_ROUTE, seal, unseal, type Env } from '../src/worker.ts';

const APP = 'https://app.example/piano/';
const WORKER = 'https://auth.example';
const STATE = 'abcdefghijklmnop1234';

const env: Env = {
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  SEAL_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, ''),
  APP_URL: APP,
};

interface Call {
  url: string;
  form: URLSearchParams;
}

function google(reply: (form: URLSearchParams) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = (input, init = {}) => {
    const form = new URLSearchParams(init.body as string);
    calls.push({ url: input as string, form });
    const { status, body } = reply(form);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { calls, fetchImpl };
}

const post = (path: string, body: unknown, origin = 'https://app.example') =>
  new Request(`${WORKER}${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

function returned(res: Response): URLSearchParams {
  const location = res.headers.get('location') ?? '';
  expect(location.startsWith(`${APP}${RETURN_ROUTE}?`)).toBe(true);
  return new URLSearchParams(location.slice(location.indexOf('?') + 1));
}

describe('the Drive sign-in helper', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the browser to Google asking for Drive files only, offline, with a fresh consent', async () => {
    const res = await handle(new Request(`${WORKER}/start?state=${STATE}`), env);
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get('location') ?? '');
    expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(to.searchParams.get('scope')).toBe(DRIVE_SCOPE);
    expect(to.searchParams.get('access_type')).toBe('offline');
    expect(to.searchParams.get('prompt')).toContain('consent');
    expect(to.searchParams.get('redirect_uri')).toBe(`${WORKER}/callback`);
    expect(to.searchParams.get('state')).toBe(STATE);
  });

  it('refuses a missing or odd state', async () => {
    expect((await handle(new Request(`${WORKER}/start`), env)).status).toBe(400);
    expect((await handle(new Request(`${WORKER}/start?state=<x>`), env)).status).toBe(400);
  });

  it('swaps the code for a pass and a sealed key, and sends both back to the app', async () => {
    const g = google(() => ({
      status: 200,
      body: { access_token: 'pass-1', expires_in: 3599, refresh_token: 'refresh-1' },
    }));
    const res = await handle(
      new Request(`${WORKER}/callback?state=${STATE}&code=the-code`),
      env,
      g.fetchImpl,
    );
    expect(res.status).toBe(303);
    const back = returned(res);
    expect(back.get('state')).toBe(STATE);
    expect(back.get('token')).toBe('pass-1');
    expect(back.get('expires')).toBe('3599');
    const sealed = back.get('sealed') ?? '';
    expect(sealed).not.toContain('refresh-1');
    expect(await unseal(env, sealed)).toBe('refresh-1');
    expect(g.calls[0]?.form.get('client_secret')).toBe('client-secret');
    expect(g.calls[0]?.form.get('redirect_uri')).toBe(`${WORKER}/callback`);
  });

  it('sends the app an error when Google is refused or the swap fails', async () => {
    const denied = await handle(
      new Request(`${WORKER}/callback?state=${STATE}&error=access_denied`),
      env,
    );
    expect(returned(denied).get('error')).toBe('access_denied');
    const g = google(() => ({ status: 400, body: { error: 'invalid_grant' } }));
    const failed = await handle(
      new Request(`${WORKER}/callback?state=${STATE}&code=c`),
      env,
      g.fetchImpl,
    );
    expect(returned(failed).get('error')).toBe('exchange_failed');
    expect(returned(failed).get('token')).toBeNull();
  });

  it('gives a fresh pass for a sealed key, for the app only', async () => {
    const sealed = await seal(env, 'refresh-1');
    const g = google((form) => ({
      status: 200,
      body: { access_token: `pass-for-${form.get('refresh_token') ?? ''}`, expires_in: 3599 },
    }));
    const res = await handle(post('/refresh', { sealed }), env, g.fetchImpl);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(await res.json()).toEqual({ accessToken: 'pass-for-refresh-1', expiresIn: 3599 });

    const elsewhere = await handle(
      post('/refresh', { sealed }, 'https://evil.example'),
      env,
      g.fetchImpl,
    );
    expect(elsewhere.status).toBe(403);
    expect(g.calls).toHaveLength(1);
  });

  it('says signed out for a key it did not seal or Google no longer honours', async () => {
    const g = google(() => ({ status: 400, body: { error: 'invalid_grant' } }));
    const forged = await handle(
      post('/refresh', { sealed: 'bm90LXNlYWxlZC1ieS11cy1hdC1hbGw' }),
      env,
      g.fetchImpl,
    );
    expect(forged.status).toBe(401);
    expect(g.calls).toHaveLength(0);
    const revoked = await handle(
      post('/refresh', { sealed: await seal(env, 'gone') }),
      env,
      g.fetchImpl,
    );
    expect(revoked.status).toBe(401);
    expect(await revoked.json()).toEqual({ error: 'signed_out' });
  });

  it('says Google is unavailable rather than signed out when Google fails', async () => {
    const g = google(() => ({ status: 503, body: {} }));
    const res = await handle(
      post('/refresh', { sealed: await seal(env, 'refresh-1') }),
      env,
      g.fetchImpl,
    );
    expect(res.status).toBe(502);
  });

  it('revokes the key with Google on sign-out', async () => {
    const g = google(() => ({ status: 200, body: {} }));
    const res = await handle(
      post('/revoke', { sealed: await seal(env, 'refresh-1') }),
      env,
      g.fetchImpl,
    );
    expect(res.status).toBe(200);
    expect(g.calls[0]?.url).toBe('https://oauth2.googleapis.com/revoke');
    expect(g.calls[0]?.form.get('token')).toBe('refresh-1');
  });

  it('answers the browser preflight and nothing else', async () => {
    const pre = await handle(new Request(`${WORKER}/refresh`, { method: 'OPTIONS' }), env);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST');
    expect((await handle(new Request(`${WORKER}/other`), env)).status).toBe(404);
  });
});
