import { join } from 'node:path';
import { makePdf } from '@pcaa/fixtures';
import type { BestMark, Piece } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

const DEWI = 'Dewi@example.com';
const WIFE = 'wife.name@example.com';

describe('the tempo history over HTTP', () => {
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

  const as = (email: string | null, init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: {
      ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
      ...(email ? { 'x-forwarded-email': email } : {}),
    },
  });
  const send = (method: string, body: unknown): RequestInit => ({
    method,
    body: JSON.stringify(body),
  });
  const bests = async (email: string | null, query = ''): Promise<BestMark[]> => {
    const res = await app.request(`/api/bests${query}`, as(email));
    expect(res.status).toBe(200);
    return (await res.json()) as BestMark[];
  };

  async function spot(): Promise<string> {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Etude' })))
    ).json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      headers: { 'x-file-name': 'etude.pdf' },
      body: makePdf(['Etude']),
    });
    expect(upload.status).toBe(201);
    const mark = { id: 'm1', name: 'Bars 17-32', score: 'etude.pdf', page: 1, y: 10 };
    await app.request(`/api/pieces/${piece.id}/bookmarks`, as(DEWI, send('POST', mark)));
    await app.request(
      `/api/pieces/${piece.id}/bookmarks/m1/target`,
      as(DEWI, send('PUT', { targetBpm: 100 })),
    );
    return piece.id;
  }
  const raise = (id: string, email: string, bpm: number) =>
    app.request(`/api/pieces/${id}/bookmarks/m1/best`, as(email, send('PUT', { bpm })));

  it('lists a piece’s new bests, each person reading only their own, and none of them is a session', async () => {
    const id = await spot();
    expect((await raise(id, DEWI, 60)).status).toBe(200);
    expect((await raise(id, DEWI, 80)).status).toBe(200);
    expect((await raise(id, WIFE, 45)).status).toBe(200);

    expect((await bests(DEWI, `?pieceId=${id}`)).map((m) => m.bpm)).toEqual([60, 80]);
    expect((await bests(null, `?pieceId=${id}`)).map((m) => m.bpm)).toEqual([60, 80]);
    const hers = await bests(WIFE, `?pieceId=${id}`);
    expect(hers.map((m) => [m.bpm, m.who])).toEqual([[45, 'wife.name']]);

    for (const email of [DEWI, WIFE]) {
      const sessions = await app.request(`/api/sessions?pieceId=${id}`, as(email));
      expect(await sessions.json()).toEqual([]);
    }
  });

  it('lists nothing for a piece with no new best, and answers 400 to a piece id that is not one', async () => {
    const id = await spot();

    expect(await bests(DEWI, `?pieceId=${id}`)).toEqual([]);
    expect((await app.request('/api/bests?pieceId=Not%20A%20Slug', as(DEWI))).status).toBe(400);
  });
});
