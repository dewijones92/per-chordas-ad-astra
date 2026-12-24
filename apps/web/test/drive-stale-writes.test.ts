import { CoreRepo, versionOf } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { readRemovalFacts } from '../src/piece/file-removal.ts';
import { GoogleDriveFileStore } from '../src/storage/drive-store.ts';
import { freshRemovalReads } from '../src/storage/static-backend.ts';
import { createFakeDriveFetch } from './fake-drive.ts';

const MUSIC = new TextEncoder().encode('<?xml version="1.0"?><score-partwise version="3.1"/>');
const PDF = new TextEncoder().encode('%PDF-1.4\nbody');

const bit = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Bit ${id}`,
  from: 1,
  to: 4,
  fromBar: 1,
  toBar: 4,
  bestSpeed: 0,
  ...over,
});

const mark = (id: string, score: string) => ({ id, name: `Mark ${id}`, score, page: 1, y: 10 });

function twoDevices() {
  const fake = createFakeDriveFetch();
  const device = () => {
    const store = new GoogleDriveFileStore({
      getToken: () => Promise.resolve('tok'),
      fetchImpl: fake.fetchImpl,
    });
    return { store, repo: new CoreRepo({ store }) };
  };
  return { fake, laptop: device(), phone: device() };
}

describe('GoogleDriveFileStore fresh reads', () => {
  it('reads what Drive holds now when asked for a fresh read, and serves the cache otherwise', async () => {
    const { laptop, phone } = twoDevices();
    await laptop.store.writeText(['note.json'], 'one');
    expect(await phone.store.readText(['note.json'])).toBe('one');
    await laptop.store.writeText(['note.json'], 'two');
    expect(await phone.store.readText(['note.json'])).toBe('one');
    expect(await phone.store.readText(['note.json'], { fresh: true })).toBe('two');
    expect(await phone.store.readText(['note.json'])).toBe('two');
  });

  it('says a file another device removed is gone on a fresh read', async () => {
    const { laptop, phone } = twoDevices();
    await laptop.store.writeText(['note.json'], 'one');
    expect(await phone.store.readText(['note.json'])).toBe('one');
    await laptop.store.remove(['note.json']);
    expect(await phone.store.readText(['note.json'], { fresh: true })).toBeNull();
  });
});

describe('CoreRepo over Google Drive decides on what Drive holds now', () => {
  it('keeps a hard bit another device added when a stale device saves its own', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Gran Vals' });
    const music = await laptop.repo.addMusic(piece.id, 'tune.musicxml', MUSIC);
    await laptop.repo.putFileHardBits(piece.id, music.file, [bit('b1')]);
    expect((await phone.repo.getHardBits(piece.id)).files['tune.musicxml']).toHaveLength(1);

    await laptop.repo.putFileHardBits(piece.id, music.file, [bit('b2')]);
    await phone.repo.putFileHardBits(piece.id, music.file, [bit('b3')]);

    laptop.store.clearCache();
    const stored = await laptop.repo.getHardBits(piece.id);
    expect(stored.files['tune.musicxml']?.map((b) => b.id).sort()).toEqual(['b1', 'b2', 'b3']);
  });

  it('records a cold first try once a day even when two devices race for it', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Gran Vals' });
    const music = await laptop.repo.addMusic(piece.id, 'tune.musicxml', MUSIC);
    await laptop.repo.putFileHardBits(piece.id, music.file, [bit('b1')]);
    await phone.repo.getHardBits(piece.id);

    const at = '2026-12-11T09:00:00.000Z';
    await laptop.repo.putHardBitCold(piece.id, music.file, 'b1', {
      day: '2026-12-11',
      at,
      speed: 0.6,
      hand: 'both',
    });
    const answer = await phone.repo.putHardBitCold(piece.id, music.file, 'b1', {
      day: '2026-12-11',
      at: '2026-12-11T09:05:00.000Z',
      speed: 0.9,
      hand: 'both',
    });

    expect(answer.files['tune.musicxml']?.[0]?.cold?.speed).toBe(0.6);
    laptop.store.clearCache();
    expect((await laptop.repo.getHardBits(piece.id)).files['tune.musicxml']?.[0]?.cold).toEqual({
      day: '2026-12-11',
      at,
      speed: 0.6,
      hand: 'both',
    });
  });

  it('keeps a best speed another device raised when a stale device raises a lower one', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Gran Vals' });
    const music = await laptop.repo.addMusic(piece.id, 'tune.musicxml', MUSIC);
    await laptop.repo.putFileHardBits(piece.id, music.file, [bit('b1'), bit('b2')]);
    await phone.repo.getHardBits(piece.id);

    await laptop.repo.putHardBitBest(piece.id, music.file, 'b1', { bestSpeed: 0.9 });
    await phone.repo.putHardBitBest(piece.id, music.file, 'b2', { bestSpeed: 0.7 });

    laptop.store.clearCache();
    const bits = (await laptop.repo.getHardBits(piece.id)).files['tune.musicxml'];
    expect(bits?.map((b) => [b.id, b.bestSpeed])).toEqual([
      ['b1', 0.9],
      ['b2', 0.7],
    ]);
  });

  it('keeps a bookmark another device added when a stale device sets a target on its own', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    const score = await laptop.repo.addScore(piece.id, 'etude.pdf', PDF);
    await laptop.repo.putBookmark(piece.id, mark('y', score.file));
    await phone.repo.getPiece(piece.id);

    await laptop.repo.putBookmark(piece.id, mark('x', score.file));
    await phone.repo.putBookmarkTarget(piece.id, 'y', { targetBpm: 90 });

    laptop.store.clearCache();
    const stored = await laptop.repo.getPiece(piece.id);
    expect(stored.bookmarks.map((b) => [b.id, b.targetBpm])).toEqual([
      ['y', 90],
      ['x', undefined],
    ]);
  });

  it('keeps both bookmarks when two devices add one each, and does not bring back one removed meanwhile', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    const score = await laptop.repo.addScore(piece.id, 'etude.pdf', PDF);
    await laptop.repo.putBookmark(piece.id, mark('y', score.file));
    await phone.repo.getPiece(piece.id);

    await laptop.repo.putBookmark(piece.id, mark('x', score.file));
    await phone.repo.putBookmark(piece.id, mark('z', score.file));
    await laptop.repo.removeBookmark(piece.id, 'y');
    await phone.repo.putBookmark(piece.id, mark('w', score.file));

    laptop.store.clearCache();
    expect((await laptop.repo.getPiece(piece.id)).bookmarks.map((b) => b.id)).toEqual([
      'x',
      'z',
      'w',
    ]);
  });

  it('keeps another device’s change to piece.json when a stale device patches a different field', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    await phone.repo.getPiece(piece.id);

    await laptop.repo.updatePiece(piece.id, { pinned: true });
    await phone.repo.updatePiece(piece.id, { notes: 'slowly' });

    laptop.store.clearCache();
    const stored = await laptop.repo.getPiece(piece.id);
    expect(stored.pinned).toBe(true);
    expect(stored.notes).toBe('slowly');
  });

  it('keeps another device’s drawings when a stale device turns a page', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    const score = await laptop.repo.addScore(piece.id, 'etude.pdf', PDF);
    await phone.repo.getAnnotations(piece.id, score.file);

    await laptop.repo.changeAnnotations(piece.id, score.file, {
      version: 1,
      put: {
        '1': [{ id: 'm1', kind: 'text', x: 1, y: 2, text: 'legato', size: 14, colour: '#e63946' }],
      },
      remove: [],
    });
    await phone.repo.turnPage(piece.id, score.file, { page: 2, turn: 90 });

    laptop.store.clearCache();
    const stored = await laptop.repo.getAnnotations(piece.id, score.file);
    expect(stored.pages['1']).toHaveLength(1);
    expect(stored.turns?.['2']).toBe(90);
  });
});

describe('the question before a file is removed, over Google Drive', () => {
  const text = { id: 'm1', kind: 'text', x: 1, y: 2, text: 'legato', size: 14, colour: '#e63946' };

  it('names what another device saved after this one last read the piece', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    const score = await laptop.repo.addScore(piece.id, 'etude.pdf', PDF);
    const music = await laptop.repo.addMusic(piece.id, 'tune.musicxml', MUSIC);
    await laptop.repo.getAnnotations(piece.id, score.file);
    await laptop.repo.getFallingDrawings(piece.id, music.file);
    await laptop.repo.getHardBits(piece.id);
    await laptop.repo.getFingering(piece.id);
    await laptop.repo.getHands(piece.id);

    const drawing = { version: 1, put: { '1': [text] }, remove: [] };
    const note = 's0m1t0p60';
    await phone.repo.changeAnnotations(piece.id, score.file, drawing);
    await phone.repo.putBookmark(piece.id, mark('x', score.file));
    await phone.repo.changeFallingDrawings(piece.id, music.file, drawing);
    await phone.repo.putFileHardBits(piece.id, music.file, [bit('b1')]);
    await phone.repo.putFinger(piece.id, music.file, { note, finger: '1', label: 'C4' });
    await phone.repo.putHands(piece.id, music.file, {
      notes: [{ note, hand: 'left' }],
      label: 'C4',
    });

    const reads = freshRemovalReads((fn) => fn(laptop.repo));
    expect(await readRemovalFacts(reads, piece.id, score.file)).toMatchObject({
      drawings: 1,
      bookmarks: 1,
    });
    expect(await readRemovalFacts(reads, piece.id, music.file)).toMatchObject({
      drawings: 1,
      hardBits: 1,
      fingering: 1,
      hands: 1,
    });
  });
});

describe('a save over Google Drive that started from an older version', () => {
  const NOT_WHAT_IS_STORED = '1-0000000000000000';

  it('refuses notes typed over an old copy, and keeps the notes another device saved', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    await phone.repo.getPiece(piece.id);
    await laptop.repo.updatePiece(piece.id, { notes: 'from the laptop' });

    await expect(
      phone.repo.updatePiece(piece.id, {
        notes: 'from the phone',
        basedOn: { notes: [NOT_WHAT_IS_STORED] },
      }),
    ).rejects.toMatchObject({
      name: 'ChangedElsewhereError',
      current: { notes: 'from the laptop' },
    });

    laptop.store.clearCache();
    expect((await laptop.repo.getPiece(piece.id)).notes).toBe('from the laptop');
  });

  it('refuses setlists made from an old copy, and keeps the ones another device saved', async () => {
    const { laptop, phone } = twoDevices();
    await phone.repo.getSetlists();
    const newer = { setlists: [{ id: 'gig', name: 'Gig', pieceIds: [] }] };
    await laptop.repo.putSetlists(newer);

    await expect(
      phone.repo.putSetlists({ setlists: [], basedOn: [NOT_WHAT_IS_STORED] }),
    ).rejects.toMatchObject({ name: 'ChangedElsewhereError', current: newer });

    laptop.store.clearCache();
    expect(await laptop.repo.getSetlists()).toEqual(newer);
  });

  it('compares with what Drive holds now, not with this device’s cached copy', async () => {
    const { laptop, phone } = twoDevices();
    const piece = await laptop.repo.createPiece({ title: 'Etude' });
    await phone.repo.getPiece(piece.id);
    await laptop.repo.updatePiece(piece.id, { notes: 'from the laptop' });

    await expect(
      phone.repo.updatePiece(piece.id, {
        notes: 'from the phone',
        basedOn: { notes: [versionOf('')] },
      }),
    ).rejects.toMatchObject({ current: { notes: 'from the laptop' } });

    const saved = await phone.repo.updatePiece(piece.id, {
      notes: 'both',
      basedOn: { notes: [versionOf('from the laptop')] },
    });
    expect(saved.notes).toBe('both');
  });
});
