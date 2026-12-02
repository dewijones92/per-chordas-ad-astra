import { CoreRepo, type FileName } from '@pcaa/shared';
import { describe, expect, it, vi } from 'vitest';
import { AuthExpiredError } from '../src/api/errors.ts';
import {
  fetchDriveAccount,
  readCachedDriveAccount,
  readCachedToken,
  revokeDriveToken,
  writeCachedDriveAccount,
  writeCachedToken,
} from '../src/storage/drive-auth.ts';
import { GoogleDriveFileStore } from '../src/storage/drive-store.ts';
import { MemoryFileStore } from '../src/storage/idb-store.ts';

interface FakeDriveNode {
  id: string;
  name: string;
  mimeType: string;
  parentId: string;
  bytes: Uint8Array;
}

function createFakeDriveFetch(opts: { expireAfter?: number } = {}) {
  const nodes = new Map<string, FakeDriveNode>();
  let seq = 0;
  let calls = 0;
  const FOLDER = 'application/vnd.google-apps.folder';

  const nextId = () => `id-${String(++seq)}`;

  const parseQuery = (q: string) => {
    const parent = /'([^']+)' in parents/.exec(q)?.[1] ?? '';
    const nameMatch = /name = '((?:\\.|[^'])*)'/.exec(q);
    const name = nameMatch?.[1]?.replace(/\\'/g, "'").replace(/\\\\/g, '\\') ?? null;
    const foldersOnly = q.includes(`mimeType = '${FOLDER}'`);
    return { parent, name, foldersOnly };
  };

  const deleteRecursive = (id: string) => {
    nodes.delete(id);
    for (const [childId, node] of [...nodes.entries()]) {
      if (node.parentId === id) deleteRecursive(childId);
    }
  };

  const fetchImpl: typeof fetch = async (input, init = {}) => {
    calls += 1;
    if (opts.expireAfter !== undefined && calls > opts.expireAfter) {
      return new Response('Unauthorized', { status: 401 });
    }
    const rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl);
    const method = (init.method ?? 'GET').toUpperCase();

    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const { parent, name, foldersOnly } = parseQuery(url.searchParams.get('q') ?? '');
      const matching = [...nodes.values()]
        .filter((n) => n.parentId === parent)
        .filter((n) => name === null || n.name === name)
        .filter((n) => !foldersOnly || n.mimeType === FOLDER)
        .sort((a, b) => a.name.localeCompare(b.name));
      return new Response(
        JSON.stringify({
          files: matching.map((n) => ({ id: n.id, name: n.name, mimeType: n.mimeType })),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    if (url.pathname === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(typeof init.body === 'string' ? init.body : '') as {
        name: string;
        mimeType: string;
        parents?: string[];
      };
      const id = nextId();
      nodes.set(id, {
        id,
        name: meta.name,
        mimeType: meta.mimeType,
        parentId: meta.parents?.[0] ?? 'root',
        bytes: new Uint8Array(0),
      });
      return new Response(JSON.stringify({ id }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const ct = new Headers(init.headers).get('content-type') ?? '';
      const boundary = /boundary=([^\s;]+)/.exec(ct)?.[1] ?? '';
      const raw = new Uint8Array(await (init.body as Blob).arrayBuffer());
      const latin1 = new TextDecoder('latin1').decode(raw);
      const sep = `--${boundary}`;
      const parts = latin1.split(sep).slice(1, -1);
      const metaPart = parts[0] ?? '';
      const dataPart = parts[1] ?? '';
      const metaJson = metaPart.slice(metaPart.indexOf('\r\n\r\n') + 4, -2);
      const meta = JSON.parse(metaJson) as { name: string; parents?: string[] };
      const dataHeaderEnd = dataPart.indexOf('\r\n\r\n') + 4;
      const startIndex = latin1.indexOf(dataPart) + dataHeaderEnd;
      const endIndex = startIndex + dataPart.length - dataHeaderEnd - 2;
      const bytes = raw.slice(startIndex, endIndex);
      const id = nextId();
      nodes.set(id, {
        id,
        name: meta.name,
        mimeType: 'application/octet-stream',
        parentId: meta.parents?.[0] ?? 'root',
        bytes,
      });
      return new Response(JSON.stringify({ id }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    const uploadPatch = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (uploadPatch && method === 'PATCH') {
      const node = nodes.get(decodeURIComponent(uploadPatch[1] ?? ''));
      if (!node) return new Response('Not found', { status: 404 });
      node.bytes = new Uint8Array(await (init.body as Blob).arrayBuffer());
      return new Response(JSON.stringify({ id: node.id }), { status: 200 });
    }

    const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1] ?? '');
      const node = nodes.get(id);
      if (method === 'GET' && url.searchParams.get('alt') === 'media') {
        if (!node) return new Response('Not found', { status: 404 });
        return new Response(node.bytes as BodyInit, { status: 200 });
      }
      if (method === 'DELETE') {
        if (node) deleteRecursive(id);
        return new Response(null, { status: 204 });
      }
    }

    return new Response(`Unhandled ${method} ${url.href}`, { status: 500 });
  };

  return { fetchImpl, nodes };
}

describe('GoogleDriveFileStore + CoreRepo', () => {
  it('stores pieces, binary uploads, drawings, sessions and deletes subtrees through Drive v3', async () => {
    const fake = createFakeDriveFetch();
    const store = new GoogleDriveFileStore({
      getToken: () => Promise.resolve('tok-123'),
      fetchImpl: fake.fetchImpl,
    });
    const repo = new CoreRepo({ store });

    const piece = await repo.createPiece({ title: "Chopin's Prelude", artist: 'Chopin' });
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\nhello');
    const score = await repo.addScore(piece.id, 'prelude.pdf', pdfBytes);
    expect(score.file).toBe('prelude.pdf');

    await repo.changeAnnotations(piece.id, score.file, {
      version: 1,
      put: {
        '1': [
          {
            id: 'm1',
            kind: 'text',
            x: 10,
            y: 20,
            text: 'legato',
            size: 14,
            colour: '#e63946',
          },
        ],
      },
      remove: [],
    });

    await repo.addSession({
      pieceId: piece.id,
      startedAt: '2026-12-02T10:00:00.000Z',
      durationSec: 600,
      bpm: 88,
      note: 'smooth',
    });

    store.clearCache();

    const pieces = await repo.listPieces();
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.title).toBe("Chopin's Prelude");

    const readBack = await repo.readFileBytes(piece.id, score.file);
    expect(new TextDecoder().decode(readBack)).toBe('%PDF-1.4\nhello');

    const ann = await repo.getAnnotations(piece.id, score.file);
    expect(ann.pages['1']).toHaveLength(1);

    const sessions = await repo.listSessions({ pieceId: piece.id });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.bpm).toBe(88);

    await repo.removeFile(piece.id, score.file);
    expect((await repo.getPiece(piece.id)).scores).toHaveLength(0);

    await repo.deletePiece(piece.id);
    expect(await repo.listPieces()).toHaveLength(0);
  });

  it('deduplicates concurrent folder creation and surfaces 401 as AuthExpiredError', async () => {
    const fake = createFakeDriveFetch();
    const store = new GoogleDriveFileStore({
      getToken: () => Promise.resolve('tok-123'),
      fetchImpl: fake.fetchImpl,
    });
    await Promise.all([
      store.writeText(['pieces', 'alpha', 'a.txt'], 'one'),
      store.writeText(['pieces', 'alpha', 'b.txt'], 'two'),
    ]);
    const alphaFolders = [...fake.nodes.values()].filter((n) => n.name === 'alpha');
    expect(alphaFolders).toHaveLength(1);
    expect(await store.list(['pieces', 'alpha'])).toEqual(['a.txt', 'b.txt']);

    const onUnauthorized = vi.fn();
    const expiring = new GoogleDriveFileStore({
      getToken: () => Promise.resolve('tok-expired'),
      onUnauthorized,
      fetchImpl: createFakeDriveFetch({ expireAfter: 0 }).fetchImpl,
    });
    await expect(expiring.list(['pieces'])).rejects.toBeInstanceOf(AuthExpiredError);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});

describe('MemoryFileStore', () => {
  it('supports text, binary uploads, line appends, listing and subtree removal', async () => {
    const store = new MemoryFileStore();
    const repo = new CoreRepo({ store });
    const p = await repo.createPiece({ title: 'Etude' });
    await repo.addScore(p.id, 'score.pdf', new TextEncoder().encode('%PDF-1.7\nok'));
    expect(await store.list(['pieces'])).toEqual([p.id]);
    await store.appendLine(['log', '2026', '12.jsonl'], '{"a":1}');
    await store.appendLine(['log', '2026', '12.jsonl'], '{"a":2}');
    expect(await store.readText(['log', '2026', '12.jsonl'])).toBe('{"a":1}\n{"a":2}\n');
    await expect(repo.readFileBytes(p.id, 'missing.pdf' as FileName)).rejects.toThrow();
    await repo.deletePiece(p.id);
    expect(await store.list(['pieces'])).toEqual([]);
  });
});

describe('drive-auth helpers', () => {
  it('caches and clears tokens and account details', async () => {
    writeCachedToken('abc', 3600, 1000);
    expect(readCachedToken(2000)).toBe('abc');
    expect(readCachedToken(1000 + 3600 * 1000)).toBeNull();

    writeCachedDriveAccount({ email: 'pianist@example.com', displayName: 'Dewi' });
    expect(readCachedDriveAccount()).toEqual({ email: 'pianist@example.com', displayName: 'Dewi' });

    const account = await fetchDriveAccount('abc', () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ user: { displayName: 'Dewi', emailAddress: 'dewi@example.com' } }),
          { status: 200 },
        ),
      ),
    );
    expect(account).toEqual({ email: 'dewi@example.com', displayName: 'Dewi' });

    await expect(
      fetchDriveAccount('bad', () => Promise.resolve(new Response('nope', { status: 401 }))),
    ).rejects.toBeInstanceOf(AuthExpiredError);

    revokeDriveToken('abc');
    expect(readCachedToken(2000)).toBeNull();
    expect(readCachedDriveAccount()).toBeNull();
  });
});
