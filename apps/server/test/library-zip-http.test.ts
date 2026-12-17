import { join } from 'node:path';
import { makePdf } from '@pcaa/fixtures';
import { emptyResume, unzipLibrary, type Piece, type StoredEntry } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

const DEWI = 'Dewi@example.com';
const WIFE = 'wife.name@example.com';

describe('downloading your own library as a zip', () => {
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

  const as = (email: string, init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: {
      ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
      'x-forwarded-email': email,
    },
  });
  const send = (method: string, body: unknown): RequestInit => ({
    method,
    body: JSON.stringify(body),
  });
  const download = async (email: string) => {
    const res = await app.request('/api/library.zip', as(email));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    return {
      name: res.headers.get('content-disposition'),
      entries: unzipLibrary(new Uint8Array(await res.arrayBuffer())),
    };
  };
  const text = (entries: StoredEntry[], path: string): string => {
    const entry = entries.find((e) => e.path === path);
    if (entry?.kind !== 'text') throw new Error(`no text at ${path}`);
    return entry.text;
  };
  const notes = (entries: StoredEntry[]) =>
    entries
      .filter((e) => e.path.startsWith('log/'))
      .flatMap((e) => (e.kind === 'text' ? e.text.trim().split('\n') : []))
      .map((line) => JSON.parse(line) as { note: string; who?: string });

  it('gives each person the shared pieces and files with only their own log and place', async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Etude' })))
    ).json()) as Piece;
    const pdf = makePdf(['Etude']);
    const upload = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      headers: { 'x-file-name': 'etude.pdf' },
      body: pdf,
    });
    expect(upload.status).toBe(201);
    const session = (note: string) => ({
      pieceId: piece.id,
      startedAt: '2026-12-01T10:00:00.000Z',
      durationSec: 60,
      bpm: null,
      note,
    });
    expect(
      (await app.request('/api/sessions', as(DEWI, send('POST', session('his'))))).status,
    ).toBe(201);
    expect(
      (await app.request('/api/sessions', as(WIFE, send('POST', session('hers'))))).status,
    ).toBe(201);
    const place = (path: string) => ({ ...emptyResume(), lastPath: { path, at: 5 } });
    await app.request('/api/resume', as(DEWI, send('PUT', place('/his'))));
    await app.request('/api/resume', as(WIFE, send('PUT', place('/hers'))));

    const his = await download(DEWI);
    const hers = await download(WIFE);

    expect(his.name).toMatch(
      /^attachment; filename="per-chordas-ad-astra-dewi-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    expect(hers.name).toMatch(/per-chordas-ad-astra-wife\.name-/);
    for (const { entries } of [his, hers]) {
      expect(entries.some((e) => e.path.startsWith('.'))).toBe(false);
      expect(JSON.parse(text(entries, `pieces/${piece.id}/piece.json`))).toMatchObject({
        title: 'Etude',
      });
      const score = entries.find((e) => e.path === `pieces/${piece.id}/scores/etude.pdf`);
      expect(score?.kind === 'bytes' ? [...score.bytes] : null).toEqual([...pdf]);
    }
    expect(notes(his.entries)).toEqual([expect.objectContaining({ note: 'his' })]);
    expect(notes(hers.entries)).toEqual([expect.objectContaining({ note: 'hers' })]);
    expect(notes(hers.entries)[0]).not.toHaveProperty('who');
    expect(JSON.parse(text(his.entries, 'resume.json'))).toMatchObject({
      lastPath: { path: '/his' },
    });
    expect(JSON.parse(text(hers.entries, 'resume.json'))).toMatchObject({
      lastPath: { path: '/hers' },
    });
  });
});
