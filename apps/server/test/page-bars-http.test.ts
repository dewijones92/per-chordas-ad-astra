import { join } from 'node:path';
import { makePdf } from '@pcaa/fixtures';
import type { Piece } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

const DEWI = 'Dewi@example.com';
const WIFE = 'wife.name@example.com';

describe('the bars on a page over HTTP', () => {
  let cleanup: () => Promise<void>;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    const data = join(dir, 'data');
    const sync = engineFor(data, '', { idleMs: 60_000 });
    await sync.init();
    const repo = new DataRepo({ dir: data, changes: sync, log: silentLog });
    app = createApp({
      repo,
      find: findFor(repo, stubFetch()),
      resume: new ResumeStore(data, silentLog),
      sync,
      log: silentLog,
      version: 'test-1',
      trustedCidrs: ['172.21.0.0/16'],
      ownerPerson: 'dewi',
      remoteAddress: () => '172.21.0.7',
    });
  });
  afterEach(async () => cleanup());

  const as = (email: string, body?: unknown): RequestInit => ({
    method: body === undefined ? 'GET' : 'PUT',
    headers: { 'content-type': 'application/json', 'x-forwarded-email': email },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  async function etude(): Promise<string> {
    const made = await app.request('/api/pieces', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-email': DEWI },
      body: JSON.stringify({ title: 'Etude' }),
    });
    const piece = (await made.json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      headers: { 'x-file-name': 'etude.pdf', 'x-forwarded-email': DEWI },
      body: makePdf(['One', 'Two', 'Three']),
    });
    expect(upload.status).toBe(201);
    return piece.id;
  }
  const put = (id: string, score: string, page: string, email: string, body: unknown) =>
    app.request(`/api/pieces/${id}/page-bars/${score}/${page}`, as(email, body));

  it('sets and clears one page’s bars with PUT and answers with the piece, for either person', async () => {
    const id = await etude();

    const set = await put(id, 'etude.pdf', '2', DEWI, { bars: 8 });
    expect(set.status).toBe(200);
    expect(((await set.json()) as Piece).pageBars).toEqual({ 'etude.pdf': { '2': 8 } });

    const hers = await put(id, 'etude.pdf', '1', WIFE, { bars: 4 });
    expect(hers.status).toBe(200);
    expect(((await hers.json()) as Piece).pageBars).toEqual({ 'etude.pdf': { '1': 4, '2': 8 } });

    const read = await app.request(`/api/pieces/${id}`, as(DEWI));
    expect(((await read.json()) as Piece).pageBars).toEqual({ 'etude.pdf': { '1': 4, '2': 8 } });

    const cleared = await put(id, 'etude.pdf', '1', DEWI, { bars: null });
    expect(((await cleared.json()) as Piece).pageBars).toEqual({ 'etude.pdf': { '2': 8 } });
  });

  it('answers 422 to a score the piece does not have, 400 to a bad body or page, 404 to no piece', async () => {
    const id = await etude();

    expect((await put(id, 'missing.pdf', '1', DEWI, { bars: 8 })).status).toBe(422);
    expect((await put(id, 'etude.pdf', '1', DEWI, { bars: 0 })).status).toBe(400);
    expect((await put(id, 'etude.pdf', '1', DEWI, { bars: 'eight' })).status).toBe(400);
    expect((await put(id, 'etude.pdf', '1', DEWI, { bars: 8, page: 3 })).status).toBe(400);
    expect((await put(id, 'etude.pdf', 'two', DEWI, { bars: 8 })).status).toBe(400);
    expect((await put(id, 'etude.pdf', '0', DEWI, { bars: 8 })).status).toBe(400);
    expect((await put(id, 'etude.pdf', '1.5', DEWI, { bars: 8 })).status).toBe(400);
    expect((await put('nothing-here', 'etude.pdf', '1', DEWI, { bars: 8 })).status).toBe(404);
    expect(
      ((await (await app.request(`/api/pieces/${id}`, as(DEWI))).json()) as Piece).pageBars,
    ).toBeUndefined();
  });
});
