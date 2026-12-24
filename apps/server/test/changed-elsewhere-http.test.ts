import { join } from 'node:path';
import { versionOf, type Piece, type Setlists } from '@pcaa/shared';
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

  it('takes a save that started from what is stored, and answers without any version', async () => {
    const { id } = await etude();
    const saved = await send('PATCH', `/api/pieces/${id}`, {
      notes: 'one',
      tags: ['study'],
      targetBpm: 90,
      basedOn: { notes: [versionOf('')], tags: [versionOf([])], targetBpm: [versionOf(null)] },
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).not.toHaveProperty('basedOn');
    expect(await stored(id)).toMatchObject({ notes: 'one', tags: ['study'], targetBpm: 90 });

    const gig = [{ id: 'gig', name: 'Gig', pieceIds: [id] }];
    const lists = await send('PUT', '/api/setlists', {
      setlists: gig,
      basedOn: [versionOf({ setlists: [] })],
    });
    expect(lists.status).toBe(200);
    expect(await lists.json()).toEqual({ setlists: gig });
  });

  it('takes a tab’s own quick saves, a retry whose first try had landed, and an undo and redo', async () => {
    const { id } = await etude();
    const save = async (notes: string, from: string[]) =>
      (
        await send('PATCH', `/api/pieces/${id}`, {
          notes,
          basedOn: { notes: from.map(versionOf) },
        })
      ).status;

    expect(await save('one', [''])).toBe(200);
    expect(await save('one two', ['', 'one'])).toBe(200);
    expect(await save('one two', ['', 'one'])).toBe(200);
    expect(await save('one', ['one two'])).toBe(200);
    expect(await save('one two', ['one'])).toBe(200);
    expect((await stored(id)).notes).toBe('one two');
  });

  it('refuses the whole patch and names only the fields that were changed elsewhere', async () => {
    const { id } = await etude();
    await send('PATCH', `/api/pieces/${id}`, { notes: 'newer', tags: ['study'] });

    const refused = await send('PATCH', `/api/pieces/${id}`, {
      notes: 'stale',
      tags: ['study', 'scales'],
      basedOn: { notes: [versionOf('')], tags: [versionOf(['study'])] },
    });

    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { current: unknown }).current).toEqual({ notes: 'newer' });
    expect((await stored(id)).tags).toEqual(['study']);
  });

  it('refuses one of two stale saves sent at the same moment, and keeps the other', async () => {
    const { id } = await etude();
    const save = (notes: string) =>
      send('PATCH', `/api/pieces/${id}`, { notes, basedOn: { notes: [versionOf('')] } });

    const answers = await Promise.all([save('left'), save('right')]);

    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    const kept = answers[0]?.status === 200 ? 'left' : 'right';
    expect((await stored(id)).notes).toBe(kept);
  });

  it('takes a save that names no version, as a tab opened before this did', async () => {
    const { id } = await etude();
    await send('PATCH', `/api/pieces/${id}`, { notes: 'newer' });
    expect((await send('PATCH', `/api/pieces/${id}`, { notes: 'old tab' })).status).toBe(200);
    expect((await stored(id)).notes).toBe('old tab');
    expect((await send('PUT', '/api/setlists', { setlists: [] })).status).toBe(200);
  });
});
