import { join } from 'node:path';
import type { Piece, Setlists } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

const NOT_WHAT_IS_STORED = '1-0000000000000000';

describe('a save that started from an older version, over HTTP', () => {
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
      remoteAddress: () => '172.21.0.7',
    });
  });
  afterEach(async () => cleanup());

  const send = (method: string, path: string, body: unknown) =>
    app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const etude = async () =>
    (await (await send('POST', '/api/pieces', { title: 'Etude' })).json()) as Piece;
  const stored = async (id: string) =>
    (await (await app.request(`/api/pieces/${id}`)).json()) as Piece;
  const setlists = async () => (await (await app.request('/api/setlists')).json()) as Setlists;

  it('refuses stale notes with 409, says what is stored, and keeps it', async () => {
    const { id } = await etude();
    await send('PATCH', `/api/pieces/${id}`, { notes: 'the newer notes' });

    const refused = await send('PATCH', `/api/pieces/${id}`, {
      notes: 'typed over an old copy',
      basedOn: { notes: [NOT_WHAT_IS_STORED] },
    });

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ current: { notes: 'the newer notes' } });
    expect((await stored(id)).notes).toBe('the newer notes');
  });

  it('refuses stale setlists with 409, says what is stored, and keeps it', async () => {
    const newer = { setlists: [{ id: 'gig', name: 'Gig', pieceIds: [] }] };
    await send('PUT', '/api/setlists', newer);

    const refused = await send('PUT', '/api/setlists', {
      setlists: [],
      basedOn: [NOT_WHAT_IS_STORED],
    });

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ current: newer });
    expect(await setlists()).toEqual(newer);
  });
});
