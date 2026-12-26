import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makeMscx, makePdf, PIANO_WALTZ, zipScore } from '@pcaa/fixtures';
import type { Health, Piece } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { ipInCidr, isTrusted } from '../src/http/ip.ts';
import { parseRange } from '../src/http/serve-file.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

describe('ipInCidr', () => {
  it.each([
    ['172.21.0.5', '172.21.0.0/16', true],
    ['::ffff:172.21.9.9', '172.21.0.0/16', true],
    ['172.22.0.5', '172.21.0.0/16', false],
    ['127.0.0.1', '127.0.0.0/8', true],
    ['::1', '::1/128', true],
    ['10.0.0.1', '0.0.0.0/0', true],
    ['10.0.0.1', '10.0.0.1', true],
    ['fe80::1', '127.0.0.0/8', false],
    ['300.1.1.1', '0.0.0.0/0', false],
    ['10.0.0.1', '10.0.0.0/33', false],
  ])('%s in %s → %s', (ip, cidr, expected) => {
    expect(ipInCidr(ip, cidr)).toBe(expected);
  });

  it('treats an unknown caller as untrusted', () => {
    expect(isTrusted(undefined, ['0.0.0.0/0'])).toBe(false);
  });
});

describe('parseRange', () => {
  it.each([
    ['bytes=0-9', 100, { start: 0, end: 9 }],
    ['bytes=90-', 100, { start: 90, end: 99 }],
    ['bytes=-10', 100, { start: 90, end: 99 }],
    ['bytes=50-500', 100, { start: 50, end: 99 }],
    ['bytes=100-', 100, null],
    ['bytes=-0', 100, null],
    ['bytes=5-1', 100, null],
    ['items=0-1', 100, null],
    ['bytes=-', 100, null],
  ])('%s of %d bytes', (header, size, expected) => {
    expect(parseRange(header, size)).toEqual(expected);
  });
});

describe('HTTP API', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let app: ReturnType<typeof createApp>;
  let caller: string | undefined;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    const data = join(dir, 'data');
    const web = join(dir, 'web');
    await mkdir(join(web, 'assets'), { recursive: true });
    await writeFile(join(web, 'index.html'), '<!doctype html><title>app</title>');
    await writeFile(join(web, 'assets', 'app-abc.js'), 'console.log(1)');
    await writeFile(join(web, 'sw.js'), 'console.log(2)');
    await writeFile(join(web, 'manifest.webmanifest'), '{}');
    const sync = engineFor(data, '', { idleMs: 60_000 });
    await sync.init();
    const repo = new DataRepo({ dir: data, changes: sync, log: silentLog });
    caller = '172.21.0.7';
    app = createApp({
      repo,
      find: findFor(repo, stubFetch()),
      resume: new ResumeStore(data, silentLog),
      sync,
      log: silentLog,
      version: 'test-1',
      trustedCidrs: ['172.21.0.0/16'],
      staticDir: web,
      remoteAddress: () => caller,
    });
  });
  afterEach(async () => cleanup());

  const json = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  const raw = (
    bytes: Uint8Array | ReadableStream<Uint8Array>,
    name: string,
  ): RequestInit & { duplex: 'half' } => ({
    method: 'POST',
    headers: { 'x-file-name': encodeURIComponent(name) },
    body: bytes,
    duplex: 'half',
  });

  const leftovers = async (id: string): Promise<string[]> =>
    readdir(join(dir, 'data', 'pieces', id, 'scores')).catch(() => []);

  async function createPieceWithScore(): Promise<Piece> {
    const piece = (await (
      await app.request('/api/pieces', json({ title: 'Romanza' }))
    ).json()) as Piece;
    const upload = await app.request(
      `/api/pieces/${piece.id}/scores`,
      raw(makePdf(['Romanza']), 'Romanza.pdf'),
    );
    expect(upload.status).toBe(201);
    return piece;
  }

  it('serves health to anyone, with version and sync state', async () => {
    caller = '8.8.8.8';
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Health;
    expect(body).toMatchObject({ ok: true, version: 'test-1', sync: { phase: 'clean' } });
  });

  it('refuses callers outside the trusted network', async () => {
    caller = '8.8.8.8';
    expect((await app.request('/api/pieces')).status).toBe(403);
    expect((await app.request('/')).status).toBe(403);
    caller = undefined;
    expect((await app.request('/api/pieces')).status).toBe(403);
  });

  it('creates, reads, patches and deletes a piece', async () => {
    const created = await app.request(
      '/api/pieces',
      json({ title: 'Spanish Romance', tags: ['classical'] }),
    );
    expect(created.status).toBe(201);
    const piece = (await created.json()) as Piece;
    expect(piece.id).toBe('spanish-romance');

    const patched = await app.request(`/api/pieces/${piece.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetBpm: 96 }),
    });
    expect(((await patched.json()) as Piece).targetBpm).toBe(96);

    expect((await app.request('/api/pieces')).status).toBe(200);
    expect((await app.request(`/api/pieces/${piece.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await app.request(`/api/pieces/${piece.id}`)).status).toBe(404);
  });

  it('answers 400 for a source link that is not a web address and saves a good one', async () => {
    const created = await app.request('/api/pieces', json({ title: 'Lonely Waltz' }));
    const piece = (await created.json()) as Piece;
    const patch = (body: unknown) =>
      app.request(`/api/pieces/${piece.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await patch({ source: { url: 'javascript:alert(1)', rating: null } })).status).toBe(
      400,
    );
    expect((await patch({ source: { url: 'not a link', rating: null } })).status).toBe(400);
    const ok = await patch({
      source: { url: 'https://musescore.com/user/1/scores/2', rating: null },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Piece).source?.name).toBe('MuseScore');
    expect(
      ((await (await app.request(`/api/pieces/${piece.id}`)).json()) as Piece).source?.url,
    ).toBe('https://musescore.com/user/1/scores/2');
  });

  it('maps validation failures to 400 and business rejections to 422', async () => {
    expect((await app.request('/api/pieces', json({ title: '' }))).status).toBe(400);
    expect((await app.request('/api/pieces/Not A Slug')).status).toBe(400);
    const piece = await createPieceWithScore();
    const res = await app.request(
      `/api/pieces/${piece.id}/scores`,
      raw(new TextEncoder().encode('not a pdf'), 'x.pdf'),
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'That file is not a PDF' });
    expect(await leftovers(piece.id)).toEqual(['romanza.pdf']);
    const unnamed = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      body: makePdf(['x']),
    });
    expect(unnamed.status).toBe(415);
  });

  it('serves an uploaded file whole and by byte range', async () => {
    const piece = await createPieceWithScore();
    const whole = await app.request(`/api/pieces/${piece.id}/files/romanza.pdf`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('application/pdf');
    const bytes = new Uint8Array(await whole.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');

    const part = await app.request(`/api/pieces/${piece.id}/files/romanza.pdf`, {
      headers: { range: 'bytes=0-3' },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 0-3/${String(bytes.length)}`);
    expect(await part.text()).toBe('%PDF');

    const bad = await app.request(`/api/pieces/${piece.id}/files/romanza.pdf`, {
      headers: { range: 'bytes=999999-' },
    });
    expect(bad.status).toBe(416);
  });

  it('serves every file as inert data: nosniff and a sandbox policy, whole, by range and refused', async () => {
    const piece = await createPieceWithScore();
    const music = await app.request(`/api/pieces/${piece.id}/music`, {
      method: 'POST',
      headers: { 'x-file-name': 'waltz.mscz' },
      body: zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50')),
    });
    expect(music.status).toBe(201);
    for (const name of ['romanza.pdf', 'waltz.mscz']) {
      const url = `/api/pieces/${piece.id}/files/${name}`;
      const responses = [
        await app.request(url),
        await app.request(url, { headers: { range: 'bytes=0-3' } }),
        await app.request(url, { headers: { range: 'bytes=999999999-' } }),
      ];
      expect(responses.map((r) => r.status)).toEqual([200, 206, 416]);
      for (const res of responses) {
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('content-security-policy')).toBe('sandbox');
      }
    }
  });

  it('imports PDF marks once through the API and rejects a malformed import', async () => {
    const piece = await createPieceWithScore();
    const url = `/api/pieces/${piece.id}/annotations/romanza.pdf/import`;
    const body = {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 'a', colour: '#123456', glyph: 'P', x: 1, y: 2, size: 20 }],
      },
      converted: 1,
      hidePdfAnnotations: true,
      skipped: [],
    };
    const post = (b: unknown) =>
      app.request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b),
      });
    const first = await post(body);
    expect(first.status).toBe(200);
    const doc = (await first.json()) as { pages: Record<string, unknown[]>; pdfImport: unknown };
    expect(doc.pages['1']).toHaveLength(1);
    expect(doc.pdfImport).toMatchObject({ converted: 1, hidePdfAnnotations: true });
    const second = await post({ ...body, converted: 9 });
    expect(await second.json()).toEqual(doc);
    expect((await post({ pages: 'nope' })).status).toBe(400);
  });

  it('round-trips annotations and reports dirty sync state until flushed', async () => {
    const piece = await createPieceWithScore();
    const doc = {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 'a', colour: '#123456', glyph: 'P', x: 1, y: 2, size: 20 }],
      },
    };
    const url = `/api/pieces/${piece.id}/annotations/romanza.pdf`;
    const send = (body: unknown) =>
      app.request(url, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await send(doc)).status).toBe(400);
    expect((await send({ version: 1, put: doc.pages, remove: [] })).status).toBe(200);
    expect(
      await (await app.request(`/api/pieces/${piece.id}/annotations/romanza.pdf`)).json(),
    ).toEqual(doc);
    expect(((await (await app.request('/api/sync')).json()) as { phase: string }).phase).toBe(
      'dirty',
    );
    const flushed = await app.request('/api/sync/flush', { method: 'POST' });
    expect(((await flushed.json()) as { phase: string }).phase).toBe('clean');
  });

  it('turns a page a quarter at a time, keeps the turn through drawings and an import, and refuses odd angles', async () => {
    const piece = await createPieceWithScore();
    const base = `/api/pieces/${piece.id}/annotations/romanza.pdf`;
    const turn = (body: unknown) =>
      app.request(`${base}/turn`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const turned = await turn({ page: 3, turn: 90 });
    expect(turned.status).toBe(200);
    expect(((await turned.json()) as { turns: unknown }).turns).toEqual({ '3': 90 });
    expect((await turn({ page: 3, turn: 45 })).status).toBe(400);
    expect((await turn({ page: 0, turn: 90 })).status).toBe(400);
    await app.request(base, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        put: {
          '1': [{ kind: 'stamp', id: 'a', colour: '#123456', glyph: 'P', x: 1, y: 2, size: 20 }],
        },
        remove: [],
      }),
    });
    await app.request(`${base}/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        pages: {},
        converted: 0,
        hidePdfAnnotations: false,
        skipped: [],
      }),
    });
    const after = (await (await app.request(base)).json()) as { turns: unknown; pages: object };
    expect(after.turns).toEqual({ '3': 90 });
    expect(Object.keys(after.pages)).toEqual(['1']);
    const back = (await (await turn({ page: 3, turn: 0 })).json()) as { turns?: unknown };
    expect(back.turns).toBeUndefined();
  });

  it('round-trips drawings on the falling notes of music, and refuses them for a PDF', async () => {
    const piece = await createPieceWithScore();
    const music = await app.request(`/api/pieces/${piece.id}/music`, {
      method: 'POST',
      headers: { 'x-file-name': 'waltz.mscz' },
      body: zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50')),
    });
    expect(music.status).toBe(201);
    const doc = {
      version: 1,
      pages: {
        '2': [
          { kind: 'stamp', id: 'a', colour: '#123456', glyph: 'P', x: 64.5, y: 0.25, size: 21 },
        ],
      },
    };
    const url = `/api/pieces/${piece.id}/annotations/waltz.mscz/falling`;
    expect(
      (
        await app.request(url, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version: 1, put: doc.pages, remove: [] }),
        })
      ).status,
    ).toBe(200);
    expect(await (await app.request(url)).json()).toEqual(doc);
    expect(
      await (await app.request(`/api/pieces/${piece.id}/annotations/waltz.mscz`)).json(),
    ).toEqual({ version: 1, pages: {} });
    expect(
      (await app.request(`/api/pieces/${piece.id}/annotations/romanza.pdf/falling`)).status,
    ).toBe(422);
  });

  it('records and lists practice sessions', async () => {
    const piece = await createPieceWithScore();
    const res = await app.request(
      '/api/sessions',
      json({
        pieceId: piece.id,
        startedAt: '2026-10-07T10:00:00.000Z',
        durationSec: 300,
        bpm: 80,
        note: '',
      }),
    );
    expect(res.status).toBe(201);
    const list = (await (
      await app.request(`/api/sessions?pieceId=${piece.id}`)
    ).json()) as unknown[];
    expect(list).toHaveLength(1);
  });

  it('serves the SPA: hashed assets cached forever, unknown paths fall back to index.html', async () => {
    const asset = await app.request('/assets/app-abc.js');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    const deep = await app.request('/piece/romanza');
    expect(deep.status).toBe(200);
    expect(await deep.text()).toContain('<title>app</title>');
    expect(deep.headers.get('cache-control')).toBe('no-cache');
    expect((await app.request('/api/nope')).status).toBe(404);
  });

  it('gives the service worker and the manifest their type, and has them checked every time', async () => {
    const worker = await app.request('/sw.js');
    expect(worker.headers.get('content-type')).toContain('javascript');
    expect(worker.headers.get('cache-control')).toBe('no-cache');
    const manifest = await app.request('/manifest.webmanifest');
    expect(manifest.headers.get('content-type')).toContain('application/manifest+json');
    expect(manifest.headers.get('cache-control')).toBe('no-cache');
  });

  it('keeps resume state on the server, newest entry wins, and never commits it', async () => {
    const put = (body: unknown) =>
      app.request('/api/resume', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect(await (await app.request('/api/resume')).json()).toMatchObject({ lastPath: null });
    await put({
      lastPath: { path: '/piece/a', at: 200 },
      scores: { 'a/a.pdf': { page: 3, y: 5, at: 200 } },
    });
    const merged = (await (await put({ lastPath: { path: '/piece/old', at: 100 } })).json()) as {
      lastPath: { path: string };
      scores: Record<string, { page: number }>;
    };
    expect(merged.lastPath.path).toBe('/piece/a');
    expect(merged.scores['a/a.pdf']?.page).toBe(3);
    expect((await put({ lastPath: { path: 5 } })).status).toBe(400);
    const flushed = (await (await app.request('/api/sync/flush', { method: 'POST' })).json()) as {
      phase: string;
    };
    expect(flushed.phase).toBe('clean');
  });

  it('streams uploads to disk and cuts off one that grows past the cap, leaving nothing behind', async () => {
    const piece = await createPieceWithScore();
    const first = new Uint8Array(1024 * 1024);
    first.set(new TextEncoder().encode('%PDF-'));
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(sent === 1 ? first : new Uint8Array(1024 * 1024));
        if (sent > 60) controller.close();
      },
    });
    const res = await app.request(`/api/pieces/${piece.id}/scores`, raw(endless, 'Huge.pdf'));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'PDF is over 50 MB' });
    expect(sent).toBeLessThan(56);
    expect(await leftovers(piece.id)).toEqual(['romanza.pdf']);
  });

  it('refuses JSON endpoints a cross-site form could reach (text/plain bodies)', async () => {
    const forged = await app.request('/api/pieces', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ title: 'Forged' }),
    });
    expect(forged.status).toBe(415);
    const pieces = (await (await app.request('/api/pieces')).json()) as unknown[];
    expect(pieces).toHaveLength(0);
    expect((await app.request('/api/sync/flush', { method: 'POST' })).status).toBe(200);
  });
});

describe('HTTP API with two people', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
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
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const send = (method: string, body: unknown): RequestInit => ({
    method,
    body: JSON.stringify(body),
  });
  const DEWI = 'Dewi@example.com';
  const WIFE = 'wife.name@example.com';
  const session = (pieceId: string, startedAt: string) => ({
    pieceId,
    startedAt,
    durationSec: 120,
    bpm: null,
    note: '',
  });

  it("keeps each person's practice log, resume state and best speeds apart, and old data stays the owner's", async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Gran Vals' })))
    ).json()) as Piece;
    const music = await app.request(`/api/pieces/${piece.id}/music`, {
      method: 'POST',
      headers: { 'x-file-name': 'waltz.mscz' },
      body: zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50')),
    });
    expect(music.status).toBe(201);
    const legacyLine = `${JSON.stringify({ ...session(piece.id, '2026-10-01T09:00:00.000Z'), id: 'old1' })}\n`;
    await mkdir(join(dir, 'data', 'log', '2026'), { recursive: true });
    await writeFile(join(dir, 'data', 'log', '2026', '10.jsonl'), legacyLine);

    await app.request(
      '/api/sessions',
      as(WIFE, send('POST', session(piece.id, '2026-10-30T09:00:00.000Z'))),
    );
    await app.request(
      '/api/sessions',
      as(DEWI, send('POST', session(piece.id, '2026-10-30T10:00:00.000Z'))),
    );
    const list = async (email: string | null) =>
      (
        (await (await app.request('/api/sessions', as(email))).json()) as { startedAt: string }[]
      ).map((s) => s.startedAt.slice(0, 13));
    expect(await list(DEWI)).toEqual(['2026-10-01T09', '2026-10-30T10']);
    expect(await list(null)).toEqual(['2026-10-01T09', '2026-10-30T10']);
    expect(await list(WIFE)).toEqual(['2026-10-30T09']);

    await app.request(
      '/api/resume',
      as(WIFE, send('PUT', { lastPath: { path: '/piece/hers', at: 5 } })),
    );
    await app.request(
      '/api/resume',
      as(DEWI, send('PUT', { lastPath: { path: '/piece/his', at: 6 } })),
    );
    const resume = async (email: string) =>
      (
        (await (await app.request('/api/resume', as(email))).json()) as {
          lastPath: { path: string };
        }
      ).lastPath.path;
    expect(await resume(WIFE)).toBe('/piece/hers');
    expect(await resume(DEWI)).toBe('/piece/his');

    const bit = {
      id: 'b1',
      name: 'Opening',
      from: 0,
      to: 1,
      fromBar: 1,
      toBar: 2,
      fromBeat: 1,
      toBeat: 2,
      bestSpeed: 0.6,
    };
    await app.request(`/api/pieces/${piece.id}/hard-bits/waltz.mscz`, as(DEWI, send('PUT', [bit])));
    const best = async (email: string) =>
      (
        (await (await app.request(`/api/pieces/${piece.id}/hard-bits`, as(email))).json()) as {
          files: Record<string, { bestSpeed: number; best?: unknown }[]>;
        }
      ).files['waltz.mscz']?.[0];
    expect(await best(WIFE)).toEqual({ ...bit, bestSpeed: 0 });
    await app.request(
      `/api/pieces/${piece.id}/hard-bits/waltz.mscz/b1/best`,
      as(WIFE, send('PUT', { bestSpeed: 0.35 })),
    );
    expect(await best(WIFE)).toEqual({ ...bit, bestSpeed: 0.35 });
    expect(await best(DEWI)).toEqual(bit);
    await app.request(
      `/api/pieces/${piece.id}/hard-bits/waltz.mscz/b1/best`,
      as(DEWI, send('PUT', { bestSpeed: 0.7 })),
    );
    expect(await best(WIFE)).toEqual({ ...bit, bestSpeed: 0.35 });
    expect((await best(DEWI))?.bestSpeed).toBe(0.7);
  });

  it('serves each person their own practise-today facts at /api/today', async () => {
    const id = await pieceWithTwoFiles();
    await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz`,
      as(DEWI, send('PUT', [{ ...bit('b1'), bestSpeed: 0.4 }])),
    );
    await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz/b1/best`,
      as(WIFE, send('PUT', { bestSpeed: 0.8 })),
    );
    await app.request(
      '/api/sessions',
      as(WIFE, send('POST', { ...session(id, '2026-11-02T09:00:00.000Z'), bpm: 80 })),
    );
    const facts = async (email: string | null) =>
      (await (await app.request('/api/today', as(email))).json()) as {
        pieces: {
          id: string;
          lastPractisedAt: number | null;
          bestBpm: number | null;
          bits: { bestSpeed: number }[];
        }[];
      };
    const his = await facts(DEWI);
    expect(his.pieces).toHaveLength(1);
    expect(his.pieces[0]).toMatchObject({ id, lastPractisedAt: null, bestBpm: null });
    expect(his.pieces[0]?.bits.map((b) => b.bestSpeed)).toEqual([0.4]);
    const hers = await facts(WIFE);
    expect(hers.pieces[0]).toMatchObject({
      lastPractisedAt: Date.parse('2026-11-02T09:00:00.000Z'),
      bestBpm: 80,
    });
    expect(hers.pieces[0]?.bits.map((b) => b.bestSpeed)).toEqual([0.8]);
  });

  it('keeps hard spot tempos per person through the bookmark routes, and renaming one keeps them', async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Etude' })))
    ).json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      headers: { 'x-file-name': 'etude.pdf' },
      body: makePdf(['Etude']),
    });
    expect(upload.status).toBe(201);
    const marks = [
      { id: 'm1', name: 'Bars 17-32', score: 'etude.pdf', page: 1, y: 10 },
      { id: 'm2', name: 'Coda', score: 'etude.pdf', page: 1, y: 90 },
    ];
    for (const mark of marks) {
      await app.request(`/api/pieces/${piece.id}/bookmarks`, as(DEWI, send('POST', mark)));
    }
    const route = (mark: string, leaf: string) =>
      `/api/pieces/${piece.id}/bookmarks/${mark}/${leaf}`;
    const read = async (email: string) =>
      ((await (await app.request(`/api/pieces/${piece.id}`, as(email))).json()) as Piece).bookmarks;

    const plainBest = await app.request(route('m1', 'best'), as(WIFE, send('PUT', { bpm: 50 })));
    expect(plainBest.status).toBe(422);

    const target = await app.request(
      route('m1', 'target'),
      as(DEWI, send('PUT', { targetBpm: 100 })),
    );
    expect(target.status).toBe(200);
    await app.request(route('m1', 'best'), as(DEWI, send('PUT', { bpm: 80 })));
    await app.request(route('m1', 'best'), as(WIFE, send('PUT', { bpm: 45 })));

    expect((await read(DEWI))[0]).toMatchObject({ targetBpm: 100, bestBpm: 80 });
    expect((await read(WIFE))[0]).toMatchObject({ targetBpm: 100, bestBpm: 45 });
    expect((await read(WIFE))[0]).not.toHaveProperty('best');
    expect((await read(DEWI))[1]).not.toHaveProperty('targetBpm');

    const renamed = await app.request(
      `/api/pieces/${piece.id}/bookmarks`,
      as(WIFE, send('POST', { ...marks[0], name: 'Renamed' })),
    );
    expect(renamed.status).toBe(200);
    expect((await read(DEWI))[0]).toMatchObject({ name: 'Renamed', targetBpm: 100, bestBpm: 80 });
    expect((await read(WIFE))[0]).toMatchObject({ bestBpm: 45 });

    const facts = async (email: string) =>
      (
        (await (await app.request('/api/today', as(email))).json()) as {
          pieces: { spots: { id: string; bestBpm: number; targetBpm: number }[] }[];
        }
      ).pieces[0]?.spots;
    expect(await facts(DEWI)).toMatchObject([{ id: 'm1', bestBpm: 80, targetBpm: 100 }]);
    expect(await facts(WIFE)).toMatchObject([{ id: 'm1', bestBpm: 45, targetBpm: 100 }]);

    const missing = await app.request(
      route('nope', 'target'),
      as(DEWI, send('PUT', { targetBpm: 90 })),
    );
    expect(missing.status).toBe(404);
  });

  it('adds and removes bookmarks one at a time, and no longer takes the whole list', async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Etude' })))
    ).json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/scores`, {
      method: 'POST',
      headers: { 'x-file-name': 'etude.pdf' },
      body: makePdf(['Etude']),
    });
    expect(upload.status).toBe(201);
    const base = `/api/pieces/${piece.id}/bookmarks`;
    const mark = (id: string, name: string) => ({
      id,
      name,
      score: 'etude.pdf',
      page: 1,
      y: 10,
    });
    const read = async () =>
      ((await (await app.request(`/api/pieces/${piece.id}`, as(DEWI))).json()) as Piece).bookmarks;

    const first = await app.request(base, as(DEWI, send('POST', mark('a', 'Intro'))));
    expect(first.status).toBe(200);
    expect(((await first.json()) as Piece).bookmarks.map((b) => b.id)).toEqual(['a']);
    const second = await app.request(base, as(WIFE, send('POST', mark('b', 'Coda'))));
    expect(((await second.json()) as Piece).bookmarks.map((b) => b.id)).toEqual(['a', 'b']);
    const again = await app.request(base, as(DEWI, send('POST', mark('a', 'Intro again'))));
    expect(again.status).toBe(200);
    expect((await read()).map((b) => b.name)).toEqual(['Intro again', 'Coda']);

    const removed = await app.request(`${base}/a`, as(DEWI, { method: 'DELETE' }));
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as Piece).bookmarks.map((b) => b.id)).toEqual(['b']);
    const gone = await app.request(`${base}/a`, as(DEWI, { method: 'DELETE' }));
    expect(gone.status).toBe(200);
    expect((await read()).map((b) => b.id)).toEqual(['b']);

    const noScore = await app.request(
      base,
      as(DEWI, send('POST', { ...mark('c', 'Ghost'), score: 'ghost.pdf' })),
    );
    expect(noScore.status).toBe(422);
    const malformed = await app.request(base, as(DEWI, send('POST', { id: 'c' })));
    expect(malformed.status).toBe(400);
    const wholeList = await app.request(
      `/api/pieces/${piece.id}`,
      as(DEWI, send('PATCH', { bookmarks: [mark('z', 'Whole')] })),
    );
    expect(wholeList.status).toBe(400);
    expect((await read()).map((b) => b.id)).toEqual(['b']);
  });

  it('adds and removes one piece on a setlist at a time, keeping what other devices put there', async () => {
    const make = async (title: string) => {
      const res = await app.request('/api/pieces', as(DEWI, send('POST', { title })));
      return ((await res.json()) as Piece).id;
    };
    const alpha = await make('Alpha');
    const beta = await make('Beta');
    const gamma = await make('Gamma');
    const saved = await app.request(
      '/api/setlists',
      as(DEWI, send('PUT', { setlists: [{ id: 'warm', name: 'Warm-ups', pieceIds: [alpha] }] })),
    );
    expect(saved.status).toBe(200);
    const members = async () =>
      (
        (await (await app.request('/api/setlists', as(DEWI))).json()) as {
          setlists: { id: string; pieceIds: string[] }[];
        }
      ).setlists[0]?.pieceIds;

    const first = await app.request(
      '/api/setlists/warm/pieces',
      as(DEWI, send('POST', { pieceId: beta })),
    );
    expect(first.status).toBe(200);
    expect(
      ((await first.json()) as { setlists: { pieceIds: string[] }[] }).setlists[0]?.pieceIds,
    ).toEqual([alpha, beta]);
    const stale = await app.request(
      '/api/setlists/warm/pieces',
      as(WIFE, send('POST', { pieceId: gamma })),
    );
    expect(stale.status).toBe(200);
    expect(await members()).toEqual([alpha, beta, gamma]);

    const removed = await app.request(
      `/api/setlists/warm/pieces/${beta}`,
      as(DEWI, { method: 'DELETE' }),
    );
    expect(removed.status).toBe(200);
    expect(await members()).toEqual([alpha, gamma]);
    const again = await app.request(
      `/api/setlists/warm/pieces/${beta}`,
      as(DEWI, { method: 'DELETE' }),
    );
    expect(again.status).toBe(200);
    expect(await members()).toEqual([alpha, gamma]);

    const noPiece = await app.request(
      '/api/setlists/warm/pieces',
      as(DEWI, send('POST', { pieceId: 'nope' })),
    );
    expect(noPiece.status).toBe(422);
    const noList = await app.request(
      '/api/setlists/vanished/pieces',
      as(DEWI, send('POST', { pieceId: alpha })),
    );
    expect(noList.status).toBe(404);
    const malformed = await app.request(
      '/api/setlists/warm/pieces',
      as(DEWI, send('POST', { id: alpha })),
    );
    expect(malformed.status).toBe(400);
    expect(await members()).toEqual([alpha, gamma]);
  });

  it('refuses a track whose bytes are not audio with a 422 that says so, and lists none', async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Jam' })))
    ).json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/tracks`, {
      method: 'POST',
      headers: { 'x-file-name': 'backing.mp3' },
      body: new TextEncoder().encode('This is a web page, not audio.'),
    });
    expect(upload.status).toBe(422);
    expect(((await upload.json()) as { error: string }).error).toMatch(/not an MP3/);
    const after = (await (await app.request(`/api/pieces/${piece.id}`, as(DEWI))).json()) as Piece;
    expect(after.tracks).toEqual([]);
  });

  it('saves and removes loops one at a time by id, and no longer takes a track whole', async () => {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Jam' })))
    ).json()) as Piece;
    const upload = await app.request(`/api/pieces/${piece.id}/tracks`, {
      method: 'POST',
      headers: { 'x-file-name': 'backing.wav' },
      body: new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, 0, 0, 0, 0,
      ]),
    });
    expect(upload.status).toBe(201);
    const base = `/api/pieces/${piece.id}/loops/backing.wav`;
    const loop = (id: string, name: string) => ({ id, name, startSec: 2, endSec: 4, rate: 0.75 });
    const read = async () =>
      (
        (await (await app.request(`/api/pieces/${piece.id}/loops`, as(DEWI))).json()) as {
          tracks: Record<string, { id: string; name: string }[]>;
        }
      ).tracks['backing.wav']?.map((l) => `${l.id}:${l.name}`);

    const first = await app.request(base, as(DEWI, send('POST', loop('a', 'Intro'))));
    expect(first.status).toBe(200);
    expect(
      ((await first.json()) as { tracks: Record<string, { id: string }[]> }).tracks[
        'backing.wav'
      ]?.map((l) => l.id),
    ).toEqual(['a']);
    const stale = await app.request(base, as(WIFE, send('POST', loop('b', 'Coda'))));
    expect(stale.status).toBe(200);
    const again = await app.request(base, as(DEWI, send('POST', loop('a', 'Intro again'))));
    expect(again.status).toBe(200);
    expect(await read()).toEqual(['a:Intro again', 'b:Coda']);

    const removed = await app.request(`${base}/a`, as(DEWI, { method: 'DELETE' }));
    expect(removed.status).toBe(200);
    expect(await read()).toEqual(['b:Coda']);
    const gone = await app.request(`${base}/a`, as(DEWI, { method: 'DELETE' }));
    expect(gone.status).toBe(200);
    expect(await read()).toEqual(['b:Coda']);

    const backwards = await app.request(
      base,
      as(DEWI, send('POST', { ...loop('c', 'Bad'), startSec: 9 })),
    );
    expect(backwards.status).toBe(422);
    const noTrack = await app.request(
      `/api/pieces/${piece.id}/loops/ghost.wav`,
      as(DEWI, send('POST', loop('c', 'Ghost'))),
    );
    expect(noTrack.status).toBe(422);
    const malformed = await app.request(base, as(DEWI, send('POST', { id: 'c' })));
    expect(malformed.status).toBe(400);
    const wholeList = await app.request(base, as(DEWI, send('PUT', [loop('z', 'Whole')])));
    expect(wholeList.ok).toBe(false);
    expect(await read()).toEqual(['b:Coda']);
  });

  describe('resume state of a deleted piece', () => {
    interface Resume {
      lastPath: { path: string } | null;
      opened: Record<string, unknown>;
      scores: Record<string, unknown>;
      bitsTried: Record<string, unknown>;
      todayDone: Record<string, unknown>;
    }
    const resumeOf = async (email: string): Promise<Resume> =>
      (await (await app.request('/api/resume', as(email))).json()) as Resume;
    const remember = async (email: string, id: string, at: number): Promise<void> => {
      const res = await app.request(
        '/api/resume',
        as(
          email,
          send('PUT', {
            lastPath: { path: `/piece/${id}`, at },
            opened: { [id]: { at } },
            scores: { [`${id}/a.pdf`]: { page: 2, y: 1, at } },
            bitsTried: { [`${id}/a.mscz/b1`]: { at } },
            todayDone: { [`piece/${id}`]: { at } },
          }),
        ),
      );
      expect(res.status).toBe(200);
    };
    const newPiece = async (title: string): Promise<string> => {
      const res = await app.request('/api/pieces', as(DEWI, send('POST', { title })));
      return ((await res.json()) as Piece).id;
    };

    it('is removed from every person when the piece is deleted, and other pieces keep theirs', async () => {
      const gone = await newPiece('Gone');
      const kept = await newPiece('Kept');
      await remember(DEWI, kept, 10);
      await remember(DEWI, gone, 20);
      await remember(WIFE, kept, 11);
      await remember(WIFE, gone, 21);

      const deleted = await app.request(`/api/pieces/${gone}`, as(DEWI, { method: 'DELETE' }));
      expect(deleted.status).toBe(204);

      for (const email of [DEWI, WIFE]) {
        const state = await resumeOf(email);
        expect(Object.keys(state.opened), email).toEqual([kept]);
        expect(Object.keys(state.scores), email).toEqual([`${kept}/a.pdf`]);
        expect(Object.keys(state.bitsTried), email).toEqual([`${kept}/a.mscz/b1`]);
        expect(Object.keys(state.todayDone), email).toEqual([`piece/${kept}`]);
        expect(state.lastPath, email).toBeNull();
      }
    });

    it('does not come back when another device pushes its old copy, even into a new piece with the same name', async () => {
      const gone = await newPiece('Gone');
      const beforeDelete = Date.now() - 60_000;
      await remember(DEWI, gone, beforeDelete);
      await remember(WIFE, gone, beforeDelete);
      await app.request(`/api/pieces/${gone}`, as(DEWI, { method: 'DELETE' }));

      await remember(DEWI, gone, beforeDelete);
      expect(await newPiece('Gone')).toBe(gone);
      await remember(WIFE, gone, beforeDelete);

      for (const email of [DEWI, WIFE]) {
        const state = await resumeOf(email);
        expect(state.opened, email).toEqual({});
        expect(state.scores, email).toEqual({});
        expect(state.bitsTried, email).toEqual({});
        expect(state.todayDone, email).toEqual({});
        expect(state.lastPath, email).toBeNull();
      }

      await remember(DEWI, gone, Date.now() + 1000);
      expect(Object.keys((await resumeOf(DEWI)).scores)).toEqual([`${gone}/a.pdf`]);
      expect((await resumeOf(WIFE)).scores).toEqual({});
    });

    it('is forgotten on request by a device that finds the piece gone, but never for a piece that exists', async () => {
      const live = await newPiece('Live');
      await remember(DEWI, live, 5);
      const refused = await app.request(
        `/api/resume/pieces/${live}`,
        as(DEWI, { method: 'DELETE' }),
      );
      expect(refused.status).toBe(422);
      expect(Object.keys((await resumeOf(DEWI)).opened)).toEqual([live]);

      await remember(DEWI, 'long-gone', 7);
      await remember(WIFE, 'long-gone', 8);
      const forgotten = await app.request(
        '/api/resume/pieces/long-gone',
        as(WIFE, { method: 'DELETE' }),
      );
      expect(forgotten.status).toBe(204);
      for (const email of [DEWI, WIFE]) {
        const state = await resumeOf(email);
        expect(Object.keys(state.opened), email).not.toContain('long-gone');
        expect(Object.keys(state.scores), email).not.toContain('long-gone/a.pdf');
        expect(state.lastPath?.path, email).not.toBe('/piece/long-gone');
      }
      expect(Object.keys((await resumeOf(DEWI)).opened)).toEqual([live]);
    });

    it('is not touched by deleting a piece that does not exist, which is still a 404', async () => {
      await remember(DEWI, 'never-made', 3);
      const missing = await app.request('/api/pieces/never-made', as(DEWI, { method: 'DELETE' }));
      expect(missing.status).toBe(404);
      expect(Object.keys((await resumeOf(DEWI)).opened)).toEqual(['never-made']);
    });
  });

  async function pieceWithTwoFiles(): Promise<string> {
    const piece = (await (
      await app.request('/api/pieces', as(DEWI, send('POST', { title: 'Two Files' })))
    ).json()) as Piece;
    for (const name of ['a.mscz', 'b.mscz']) {
      const res = await app.request(`/api/pieces/${piece.id}/music`, {
        method: 'POST',
        headers: { 'x-file-name': name },
        body: zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50')),
      });
      expect(res.status).toBe(201);
    }
    return piece.id;
  }
  const bit = (id: string, bestSpeed = 0) => ({
    id,
    name: id,
    from: 0,
    to: 1,
    fromBar: 1,
    toBar: 2,
    bestSpeed,
  });
  const bests = async (id: string, file: string, email: string) =>
    (
      (await (await app.request(`/api/pieces/${id}/hard-bits`, as(email))).json()) as {
        files: Record<string, { id: string; bestSpeed: number }[]>;
      }
    ).files[file] ?? [];

  it("keeps the other person's best speeds when a different music file is removed", async () => {
    const id = await pieceWithTwoFiles();
    await app.request(`/api/pieces/${id}/hard-bits/a.mscz`, as(DEWI, send('PUT', [bit('a1')])));
    await app.request(`/api/pieces/${id}/hard-bits/b.mscz`, as(DEWI, send('PUT', [bit('b1')])));
    await app.request(
      `/api/pieces/${id}/hard-bits/b.mscz/b1/best`,
      as(WIFE, send('PUT', { bestSpeed: 0.35 })),
    );
    expect((await bests(id, 'b.mscz', WIFE))[0]?.bestSpeed).toBe(0.35);
    const removed = await app.request(
      `/api/pieces/${id}/files/a.mscz`,
      as(DEWI, { method: 'DELETE' }),
    );
    expect(removed.status).toBe(200);
    expect((await bests(id, 'b.mscz', WIFE))[0]?.bestSpeed).toBe(0.35);
  });

  it('records a best speed for one hard bit without dropping a bit another person added meanwhile', async () => {
    const id = await pieceWithTwoFiles();
    await app.request(`/api/pieces/${id}/hard-bits/a.mscz`, as(DEWI, send('PUT', [bit('a1')])));
    await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz`,
      as(DEWI, send('PUT', [bit('a1'), bit('a2')])),
    );
    const raised = await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz/a1/best`,
      as(WIFE, send('PUT', { bestSpeed: 0.4 })),
    );
    expect(raised.status).toBe(200);
    expect((await bests(id, 'a.mscz', DEWI)).map((b) => b.id)).toEqual(['a1', 'a2']);
    expect((await bests(id, 'a.mscz', WIFE)).map((b) => b.bestSpeed)).toEqual([0.4, 0]);
    await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz/a1/best`,
      as(WIFE, send('PUT', { bestSpeed: 0.3 })),
    );
    expect((await bests(id, 'a.mscz', WIFE))[0]?.bestSpeed).toBe(0.4);
    await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz`,
      as(DEWI, send('PUT', [bit('a1', 0), bit('a2')])),
    );
    expect((await bests(id, 'a.mscz', WIFE))[0]?.bestSpeed).toBe(0.4);
  });

  it('records a best speed for a named hand, serves each person their own, and treats a body with no hand as both', async () => {
    const id = await pieceWithTwoFiles();
    await app.request(`/api/pieces/${id}/hard-bits/a.mscz`, as(DEWI, send('PUT', [bit('a1')])));
    const put = (email: string, body: unknown) =>
      app.request(`/api/pieces/${id}/hard-bits/a.mscz/a1/best`, as(email, send('PUT', body)));
    expect((await put(DEWI, { bestSpeed: 0.9, hand: 'right' })).status).toBe(200);
    expect((await put(WIFE, { bestSpeed: 0.4, hand: 'right' })).status).toBe(200);
    expect((await put(WIFE, { bestSpeed: 0.3 })).status).toBe(200);
    expect((await put(WIFE, { bestSpeed: 0.3, hand: 'feet' })).status).toBe(400);
    const view = async (email: string) =>
      (await bests(id, 'a.mscz', email)) as { bestSpeed: number; bestHand?: unknown }[];
    expect(await view(DEWI)).toMatchObject([{ bestSpeed: 0, bestHand: { right: 0.9 } }]);
    expect(await view(WIFE)).toMatchObject([{ bestSpeed: 0.3, bestHand: { right: 0.4 } }]);
  });

  it('forgets one hard bit with DELETE, keeps a bit another device added, and ignores a bit that is gone', async () => {
    const id = await pieceWithTwoFiles();
    await app.request(`/api/pieces/${id}/hard-bits/a.mscz`, as(DEWI, send('PUT', [bit('a1')])));
    await app.request(`/api/pieces/${id}/hard-bits/a.mscz`, as(DEWI, send('PUT', [bit('a2')])));
    const removed = await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz/a1`,
      as(DEWI, { method: 'DELETE' }),
    );
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as { files: Record<string, { id: string }[]> }).files).toEqual({
      'a.mscz': [expect.objectContaining({ id: 'a2' })],
    });
    const again = await app.request(
      `/api/pieces/${id}/hard-bits/a.mscz/a1`,
      as(DEWI, { method: 'DELETE' }),
    );
    expect(again.status).toBe(200);
    expect((await bests(id, 'a.mscz', DEWI)).map((b) => b.id)).toEqual(['a2']);
  });

  it('shares one fingering between people, and refuses a finger outside 1-5', async () => {
    const id = await pieceWithTwoFiles();
    const set = await app.request(
      `/api/pieces/${id}/fingering/a.mscz`,
      as(DEWI, send('PUT', { note: 's0m0t0p60', finger: '3', label: 'C4 in bar 1' })),
    );
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ notes: { s0m0t0p60: '3' } });
    const bad = await app.request(
      `/api/pieces/${id}/fingering/a.mscz`,
      as(DEWI, send('PUT', { note: 's0m0t0p60', finger: '7', label: 'C4' })),
    );
    expect(bad.status).toBe(400);
    const theirs = await app.request(`/api/pieces/${id}/fingering`, as(WIFE));
    expect(await theirs.json()).toEqual({ files: { 'a.mscz': { s0m0t0p60: '3' } } });
  });

  it('shares one set of hand moves between people, moves a chord in one request, and refuses a hand that is not right or left', async () => {
    const id = await pieceWithTwoFiles();
    const empty = await app.request(`/api/pieces/${id}/hands`, as(DEWI));
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ files: {} });
    const chord = await app.request(
      `/api/pieces/${id}/hands/a.mscz`,
      as(
        DEWI,
        send('PUT', {
          notes: [
            { note: 's0m0t0p60', hand: 'left' },
            { note: 's0m0t0p64', hand: 'left' },
          ],
          label: 'C4 in bar 1 and 1 more',
        }),
      ),
    );
    expect(chord.status).toBe(200);
    expect(await chord.json()).toEqual({ notes: { s0m0t0p60: 'left', s0m0t0p64: 'left' } });
    const bad = await app.request(
      `/api/pieces/${id}/hands/a.mscz`,
      as(DEWI, send('PUT', { notes: [{ note: 's0m0t0p60', hand: 'both' }], label: 'C4' })),
    );
    expect(bad.status).toBe(400);
    const unknown = await app.request(
      `/api/pieces/${id}/hands/ghost.mscz`,
      as(DEWI, send('PUT', { notes: [{ note: 's0m0t0p60', hand: 'left' }], label: 'C4' })),
    );
    expect(unknown.status).toBe(422);
    const theirs = await app.request(`/api/pieces/${id}/hands`, as(WIFE));
    expect(await theirs.json()).toEqual({
      files: { 'a.mscz': { s0m0t0p60: 'left', s0m0t0p64: 'left' } },
    });
  });

  it("labels replies with the person and refuses a resume push from someone else's browser cache", async () => {
    const mine = await app.request('/api/resume', as(WIFE));
    expect(mine.headers.get('x-person')).toBe('wife.name');
    const refused = await app.request(
      '/api/resume',
      as(WIFE, {
        ...send('PUT', { lastPath: { path: '/piece/his', at: 9 } }),
        headers: { 'x-resume-person': 'dewi' },
      }),
    );
    expect(refused.status).toBe(409);
    const resume = (await (await app.request('/api/resume', as(WIFE))).json()) as {
      lastPath: unknown;
    };
    expect(resume.lastPath).toBeNull();
    const accepted = await app.request(
      '/api/resume',
      as(WIFE, {
        ...send('PUT', { lastPath: { path: '/piece/hers', at: 9 } }),
        headers: { 'x-resume-person': 'wife.name' },
      }),
    );
    expect(accepted.status).toBe(200);
  });

  it("never hides the owner's sessions if the owner setting is later unset", async () => {
    const id = await pieceWithTwoFiles();
    await app.request(
      '/api/sessions',
      as(DEWI, send('POST', session(id, '2026-10-30T11:00:00.000Z'))),
    );
    const repo = new DataRepo({
      dir: join(dir, 'data'),
      changes: { markDirty: () => undefined },
      log: silentLog,
    });
    expect(await repo.listSessions()).toHaveLength(1);
  });
});
