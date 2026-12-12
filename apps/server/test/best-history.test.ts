import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makePdf } from '@pcaa/fixtures';
import { BestMark, PracticeSession, type Slug } from '@pcaa/shared';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataRepo } from '../src/store/data-repo.ts';
import { personOf } from '../src/person.ts';
import { tempDir } from './helpers.ts';

class RecordingChanges {
  readonly descriptions: string[] = [];
  markDirty(description: string): void {
    this.descriptions.push(description);
  }
}

const pdf = makePdf(['Exercise 1', 'Exercise 2', 'Exercise 3']);
const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
const NOW = '2026-10-07T12:00:00.000Z';
const LOG = ['log', '2026', '10.jsonl'];
const dewi = personOf('dewi@example.com', 'dewi');
const wife = personOf('wife@example.com', 'dewi');

describe('the tempo history: one practice-log line per new best', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const errors: string[] = [];

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    errors.length = 0;
    const log = pino({ level: 'error' }, { write: (line: string) => errors.push(line) });
    repo = new DataRepo({ dir, changes, log, now: () => new Date(NOW) });
  });
  afterEach(async () => cleanup());

  async function etude() {
    const piece = await repo.createPiece({ title: 'Etude' });
    const ref = await repo.addScore(piece.id, 'etude.pdf', new Blob([pdf]));
    await repo.putBookmark(piece.id, {
      id: 'm1',
      name: 'Bars 17-32',
      score: ref.file,
      page: 2,
      y: 100,
    });
    await repo.putBookmark(piece.id, { id: 'm2', name: 'Coda', score: ref.file, page: 3, y: 10 });
    await repo.putBookmarkTarget(piece.id, 'm1', { targetBpm: 100 }, dewi);
    await repo.putBookmarkTarget(piece.id, 'm2', { targetBpm: 100 }, dewi);
    return { id: piece.id, file: ref.file };
  }

  async function vals() {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const ref = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, ref.file, [
      { id: 'b1', name: 'The run', from: 11, to: 15, fromBar: 12, toBar: 16, bestSpeed: 0 },
    ]);
    return { id: piece.id, file: ref.file };
  }

  const logLines = async (): Promise<unknown[]> =>
    (await readFile(join(dir, ...LOG), 'utf8'))
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as unknown);

  it('writes a line for each new best of a hard spot, naming the piece, the spot and the tempo', async () => {
    const { id, file } = await etude();

    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);

    const marks = await repo.listBests({ pieceId: id }, dewi);
    expect(marks.map((m) => [m.key, m.bpm, m.startedAt])).toEqual([
      [`${id}/${file}/m1`, 60, NOW],
      [`${id}/${file}/m1`, 80, NOW],
    ]);
    expect(marks.every((m) => m.kind === 'best' && m.pieceId === id)).toBe(true);
    expect(marks.every((m) => m.speed === undefined && m.who === undefined)).toBe(true);
  });

  it('writes nothing when a best is not faster, and nothing when it is refused', async () => {
    const { id } = await etude();
    await repo.putBookmarkBest(id, 'm1', { bpm: 70 }, dewi);

    await repo.putBookmarkBest(id, 'm1', { bpm: 70 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 55 }, dewi);
    await repo.putBookmarkTarget(id, 'm2', { targetBpm: null }, dewi);
    await expect(repo.putBookmarkBest(id, 'm2', { bpm: 90 }, dewi)).rejects.toThrow();
    await expect(repo.putBookmarkBest(id, 'nope', { bpm: 90 }, dewi)).rejects.toThrow();

    expect((await repo.listBests({ pieceId: id }, dewi)).map((m) => m.bpm)).toEqual([70]);
  });

  it('writes a line for each new best of a hard bit, with the speed and the hand', async () => {
    const { id, file } = await vals();

    await repo.putHardBitBest(id, file, 'b1', { bestSpeed: 0.65 }, dewi);
    await repo.putHardBitBest(id, file, 'b1', { bestSpeed: 0.8, hand: 'right' }, dewi);
    await repo.putHardBitBest(id, file, 'b1', { bestSpeed: 0.7 }, dewi);
    await repo.putHardBitBest(id, file, 'b1', { bestSpeed: 0.6, hand: 'right' }, dewi);

    const marks = await repo.listBests({ pieceId: id }, dewi);
    expect(marks.map((m) => [m.key, m.speed, m.hand, m.bpm])).toEqual([
      [`${id}/${file}/b1`, 0.65, 'both', undefined],
      [`${id}/${file}/b1`, 0.8, 'right', undefined],
      [`${id}/${file}/b1`, 0.7, 'both', undefined],
    ]);
  });

  it('keeps the lines in the month’s practice log, with no file of its own, and every line parses as a best', async () => {
    const { id } = await etude();
    await repo.addSession({
      pieceId: id,
      startedAt: '2026-10-07T08:00:00.000Z',
      durationSec: 600,
      bpm: 90,
      note: '',
    });

    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);

    expect(await readdir(join(dir, 'log'))).toEqual(['2026']);
    expect(await readdir(join(dir, 'log', '2026'))).toEqual(['10.jsonl']);
    const lines = await logLines();
    expect(lines).toHaveLength(2);
    expect(PracticeSession.safeParse(lines[0]).success).toBe(true);
    expect(BestMark.safeParse(lines[1]).success).toBe(true);
  });

  it('is not practised time: the sessions list, the log’s totals and Practise today never see a best line', async () => {
    const { id } = await etude();
    await repo.addSession({
      pieceId: id,
      startedAt: '2026-10-07T08:00:00.000Z',
      durationSec: 600,
      bpm: 90,
      note: '',
    });
    const before = await repo.getTodayFacts(dewi);

    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);

    const sessions = await repo.listSessions({ pieceId: id }, dewi);
    expect(sessions).toHaveLength(1);
    expect(sessions.reduce((sum, s) => sum + s.durationSec, 0)).toBe(600);
    const after = await repo.getTodayFacts(dewi);
    const piece = after.pieces.find((p) => p.id === id);
    expect(piece?.lastPractisedAt).toBe(Date.parse('2026-10-07T08:00:00.000Z'));
    expect(piece?.bestBpm).toBe(90);
    expect(before.pieces.find((p) => p.id === id)?.lastPractisedAt).toBe(piece?.lastPractisedAt);
  });

  it('adds no session at all for a piece that only has best lines', async () => {
    const { id } = await etude();

    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);

    expect(await repo.listSessions({}, dewi)).toEqual([]);
    expect(await repo.listSessions({ pieceId: id }, dewi)).toEqual([]);
    const piece = (await repo.getTodayFacts(dewi)).pieces.find((p) => p.id === id);
    expect(piece?.lastPractisedAt).toBeNull();
    expect(piece?.bestBpm).toBeNull();
  });

  it('does not report a best line as a corrupt line, and still reports one that is', async () => {
    const { id } = await etude();
    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);
    await repo.listSessions({}, dewi);
    expect(errors).toEqual([]);

    await writeFile(join(dir, ...LOG), '{"bogus":true}\n', { flag: 'a' });
    await repo.listSessions({}, dewi);
    expect(errors).toHaveLength(1);
    expect(await repo.listBests({ pieceId: id }, dewi)).toHaveLength(1);
  });

  it('keeps a person’s lines apart: each reads only their own, and a second person’s carry who', async () => {
    const { id } = await etude();
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 45 }, wife);
    await repo.putBookmarkBest(id, 'm1', { bpm: 50 }, wife);

    expect((await repo.listBests({ pieceId: id }, dewi)).map((m) => m.bpm)).toEqual([80]);
    const hers = await repo.listBests({ pieceId: id }, wife);
    expect(hers.map((m) => [m.bpm, m.who])).toEqual([
      [45, 'wife'],
      [50, 'wife'],
    ]);
    const lines = (await logLines()) as { who?: string }[];
    expect(lines.filter((l) => l.who === undefined)).toHaveLength(1);
  });

  it('filters by piece', async () => {
    const one = await etude();
    const two = await vals();
    await repo.putBookmarkBest(one.id, 'm1', { bpm: 60 }, dewi);
    await repo.putHardBitBest(two.id, two.file, 'b1', { bestSpeed: 0.6 }, dewi);

    expect(await repo.listBests({ pieceId: one.id }, dewi)).toHaveLength(1);
    expect(await repo.listBests({ pieceId: two.id }, dewi)).toHaveLength(1);
    expect(await repo.listBests({}, dewi)).toHaveLength(2);
    expect(await repo.listBests({ pieceId: 'nowhere' as Slug }, dewi)).toEqual([]);
  });

  it('puts a best line in the same commit as the best it records, with no commit message of its own', async () => {
    const { id } = await etude();
    const writes = changes.descriptions.length;

    await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);

    expect(changes.descriptions.slice(writes)).toEqual([
      "Hard spot 'Bars 17-32' up to 60 bpm in 'Etude'",
    ]);
  });
});

describe('a best line and a session never share a shape', () => {
  it('is not a session: a best line fails the session schema, and a session fails the best one', () => {
    const best = {
      kind: 'best',
      id: 'x1',
      pieceId: 'etude',
      startedAt: NOW,
      key: 'etude/etude.pdf/m1',
      bpm: 60,
    };
    const session = {
      id: 's1',
      pieceId: 'etude',
      startedAt: NOW,
      durationSec: 60,
      bpm: 60,
      note: '',
    };

    expect(PracticeSession.safeParse(best).success).toBe(false);
    expect(BestMark.safeParse(session).success).toBe(false);
    expect(BestMark.safeParse(best).success).toBe(true);
  });
});
