import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makePdf } from '@pcaa/fixtures';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataRepo, NotFoundError, RejectedError } from '../src/store/data-repo.ts';
import { personOf } from '../src/person.ts';
import { tempDir } from './helpers.ts';

class RecordingChanges {
  readonly descriptions: string[] = [];
  markDirty(description: string): void {
    this.descriptions.push(description);
  }
}

const pdf = makePdf(['Exercise 1', 'Exercise 2', 'Exercise 3']);
const dewi = personOf('dewi@example.com', 'dewi');
const wife = personOf('wife@example.com', 'dewi');
const T0 = '2026-12-12T09:00:00.000Z';
const T1 = '2026-12-12T09:30:00.000Z';

describe('the bars on each page of a score, saved one page at a time', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  let clock: string;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    clock = T0;
    const log = pino({ level: 'silent' });
    repo = new DataRepo({ dir, changes, log, now: () => new Date(clock) });
  });
  afterEach(async () => cleanup());

  async function etude() {
    const piece = await repo.createPiece({ title: 'Etude' });
    const ref = await repo.addScore(piece.id, 'etude.pdf', new Blob([pdf]));
    const other = await repo.addScore(piece.id, 'duet.pdf', new Blob([pdf]));
    changes.descriptions.length = 0;
    return { id: piece.id, file: ref.file, other: other.file };
  }

  const stored = async (id: string) =>
    JSON.parse(await readFile(join(dir, 'pieces', id, 'piece.json'), 'utf8')) as {
      pageBars?: Record<string, Record<string, number>>;
      updatedAt: string;
    };

  it('sets the bars of one page and answers with the piece', async () => {
    const { id, file } = await etude();

    const piece = await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);

    expect(piece.pageBars).toEqual({ [file]: { '2': 8 } });
    expect((await stored(id)).pageBars).toEqual({ [file]: { '2': 8 } });
    expect(changes.descriptions).toEqual([`Page 2 of ${file} turns after 8 bars in 'Etude'`]);
  });

  it('changes only that page: the other pages and the other scores keep theirs', async () => {
    const { id, file, other } = await etude();
    await repo.putPageBars(id, file, 1, { bars: 4 }, dewi);
    await repo.putPageBars(id, other, 1, { bars: 12 }, dewi);

    const piece = await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);
    const again = await repo.putPageBars(id, file, 1, { bars: 6 }, dewi);

    expect(piece.pageBars).toEqual({ [file]: { '1': 4, '2': 8 }, [other]: { '1': 12 } });
    expect(again.pageBars).toEqual({ [file]: { '1': 6, '2': 8 }, [other]: { '1': 12 } });
  });

  it('clears a page with null, drops a score left with no pages and the whole field when it is empty', async () => {
    const { id, file, other } = await etude();
    await repo.putPageBars(id, file, 1, { bars: 4 }, dewi);
    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);
    await repo.putPageBars(id, other, 3, { bars: 2 }, dewi);

    const one = await repo.putPageBars(id, file, 1, { bars: null }, dewi);
    const two = await repo.putPageBars(id, file, 2, { bars: null }, dewi);
    const none = await repo.putPageBars(id, other, 3, { bars: null }, dewi);

    expect(one.pageBars).toEqual({ [file]: { '2': 8 }, [other]: { '3': 2 } });
    expect(two.pageBars).toEqual({ [other]: { '3': 2 } });
    expect('pageBars' in none).toBe(false);
    expect('pageBars' in (await stored(id))).toBe(false);
    expect(changes.descriptions.at(-1)).toBe(`Page 3 of ${other} no longer turns in 'Etude'`);
  });

  it('writes nothing and commits nothing when the page already has those bars, or none to clear', async () => {
    const { id, file } = await etude();
    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);
    changes.descriptions.length = 0;
    clock = T1;

    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);
    await repo.putPageBars(id, file, 3, { bars: null }, dewi);

    expect(changes.descriptions).toEqual([]);
    expect((await stored(id)).updatedAt).toBe(T0);
  });

  it('is a setting, not an edit of the piece: it leaves the changed time alone', async () => {
    const { id, file } = await etude();
    const before = (await stored(id)).updatedAt;
    clock = T1;

    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);

    expect((await stored(id)).updatedAt).toBe(before);
  });

  it('is the piece’s own, so a second person sees the same bars', async () => {
    const { id, file } = await etude();

    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);

    expect((await repo.getPiece(id)).pageBars).toEqual({ [file]: { '2': 8 } });
    const hers = await repo.putPageBars(id, file, 1, { bars: 4 }, wife);
    expect(hers.pageBars).toEqual({ [file]: { '1': 4, '2': 8 } });
  });

  it('refuses a score the piece does not have, a bad count and a bad page, and writes nothing', async () => {
    const { id, file } = await etude();

    await expect(repo.putPageBars(id, 'missing.pdf', 1, { bars: 8 }, dewi)).rejects.toBeInstanceOf(
      RejectedError,
    );
    await expect(repo.putPageBars(id, file, 1, { bars: 0 }, dewi)).rejects.toThrow();
    await expect(repo.putPageBars(id, file, 1, { bars: 65 }, dewi)).rejects.toThrow();
    await expect(repo.putPageBars(id, file, 1, { bars: 2.5 }, dewi)).rejects.toThrow();
    await expect(repo.putPageBars(id, file, 0, { bars: 8 }, dewi)).rejects.toThrow();
    await expect(repo.putPageBars(id, file, 1.5, { bars: 8 }, dewi)).rejects.toThrow();
    await expect(repo.putPageBars(id, file, Number.NaN, { bars: 8 }, dewi)).rejects.toThrow();

    expect(changes.descriptions).toEqual([]);
    expect('pageBars' in (await stored(id))).toBe(false);
  });

  it('refuses a piece that is not there', async () => {
    await expect(
      repo.putPageBars('nothing' as never, 'etude.pdf', 1, { bars: 8 }, dewi),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('is forgotten with the score: removing a score takes its page bars and keeps the others', async () => {
    const { id, file, other } = await etude();
    await repo.putPageBars(id, file, 1, { bars: 4 }, dewi);
    await repo.putPageBars(id, other, 1, { bars: 12 }, dewi);

    const piece = await repo.removeFile(id, file);

    expect(piece.pageBars).toEqual({ [other]: { '1': 12 } });
    expect((await stored(id)).pageBars).toEqual({ [other]: { '1': 12 } });
  });

  it('drops the field altogether when the only score with page bars is removed', async () => {
    const { id, file } = await etude();
    await repo.putPageBars(id, file, 1, { bars: 4 }, dewi);

    const piece = await repo.removeFile(id, file);

    expect('pageBars' in piece).toBe(false);
    expect('pageBars' in (await stored(id))).toBe(false);
  });

  it('is not touched by saving a bookmark or editing the piece’s other fields', async () => {
    const { id, file } = await etude();
    await repo.putPageBars(id, file, 2, { bars: 8 }, dewi);

    await repo.putBookmark(id, { id: 'm1', name: 'Coda', score: file, page: 3, y: 10 }, dewi);
    const edited = await repo.updatePiece(id, { notes: 'slowly' });

    expect(edited.pageBars).toEqual({ [file]: { '2': 8 } });
  });
});
