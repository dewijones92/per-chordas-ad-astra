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
import { createFakeDriveFetch } from './fake-drive.ts';

const storeOn = (fake: ReturnType<typeof createFakeDriveFetch>) =>
  new GoogleDriveFileStore({
    getToken: () => Promise.resolve('tok-123'),
    fetchImpl: fake.fetchImpl,
  });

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

describe('GoogleDriveFileStore with more than one writer', () => {
  const log = ['log', '2026', '12.jsonl'];

  it('appends to what Drive holds now, not to what this device read earlier', async () => {
    const fake = createFakeDriveFetch();
    const laptop = storeOn(fake);
    const phone = storeOn(fake);
    await laptop.appendLine(log, 'one');
    expect(await phone.readText(log)).toBe('one\n');
    await laptop.appendLine(log, 'two');
    await phone.appendLine(log, 'three');
    expect(await storeOn(fake).readText(log)).toBe('one\ntwo\nthree\n');
  });

  it('creates one file when two writes to a new path overlap', async () => {
    const fake = createFakeDriveFetch();
    const store = storeOn(fake);
    await Promise.all([
      store.writeText(['resume.json'], 'first'),
      store.writeText(['resume.json'], 'second'),
    ]);
    const copies = [...fake.nodes.values()].filter((n) => n.name === 'resume.json');
    expect(copies).toHaveLength(1);
    expect(await storeOn(fake).readText(['resume.json'])).toBe('second');
  });

  it('keeps every line when appends to a new file overlap', async () => {
    const fake = createFakeDriveFetch();
    const store = storeOn(fake);
    await Promise.all([store.appendLine(log, 'a'), store.appendLine(log, 'b')]);
    expect(await storeOn(fake).readText(log)).toBe('a\nb\n');
  });

  it('reads the newest copy when two devices created the same file', async () => {
    const fake = createFakeDriveFetch();
    await storeOn(fake).writeText(['resume.json'], 'old');
    const parent = [...fake.nodes.values()].find((n) => n.name === 'resume.json')?.parentId ?? '';
    fake.addFile(parent, 'resume.json', 'new');
    expect(await storeOn(fake).readText(['resume.json'])).toBe('new');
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
