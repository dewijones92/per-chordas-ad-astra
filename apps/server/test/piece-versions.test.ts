import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FileName, Piece, versionOf, type Slug } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataRepo } from '../src/store/data-repo.ts';
import { silentLog, tempDir } from './helpers.ts';

const zip = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])]);
const mp3 = new Blob([new TextEncoder().encode('ID3'), new Uint8Array(13)]);
const easy = FileName.parse('easy.mxl');
const full = FileName.parse('full.mxl');
const recording = FileName.parse('easy.mp3');
const playedBy = FileName.parse('easy.performance.json');
const checks = [
  {
    on: '2026-12-27',
    by: 'Note checker',
    kind: 'program' as const,
    result: 'passed' as const,
    note: 'Every bar adds up.',
  },
  {
    on: '2026-12-28',
    by: 'Second Opus review',
    kind: 'agent' as const,
    result: 'fixed' as const,
    note: 'Found five clashes in the left hand; all moved.',
  },
];
const easyFacts = {
  about: 'The whole tune, no big stretches.',
  level: 'easy' as const,
  recording,
  performance: playedBy,
  checks,
};

describe('what is written about a piece and its versions', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let descriptions: string[];
  let repo: DataRepo;
  let id: Slug;

  const pieceFile = () => join(dir, 'pieces', id, 'piece.json');
  const stored = async () => JSON.parse(await readFile(pieceFile(), 'utf8')) as unknown;
  const easyVersion = async () => (await repo.getPiece(id)).music.find((m) => m.file === easy);

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    descriptions = [];
    repo = new DataRepo({
      dir,
      changes: {
        markDirty: (description: string) => {
          descriptions.push(description);
        },
      },
      log: silentLog,
      now: () => new Date('2026-12-28T12:00:00.000Z'),
    });
    ({ id } = await repo.createPiece({ title: 'Lágrima' }));
    await repo.addMusic(id, 'easy.mxl', zip);
    await repo.addMusic(id, 'full.mxl', zip);
    await repo.addTrack(id, 'easy.mp3', mp3);
    const piece = await repo.getPiece(id);
    const described = {
      ...piece,
      folder: 'Guitar to piano/Tárrega',
      about: 'A tear.',
      music: piece.music.map((m) => (m.file === easy ? { ...m, ...easyFacts } : m)),
    };
    await writeFile(pieceFile(), JSON.stringify(described));
    await writeFile(join(dir, 'pieces', id, 'music', playedBy), '{"notes":[]}');
  });
  afterEach(async () => cleanup());

  it('writes none of the new fields until one is used', async () => {
    const plain = await repo.createPiece({ title: 'Plain' });
    await repo.addMusic(plain.id, 'plain.mxl', zip);
    await repo.updatePiece(plain.id, { artist: 'Trad.' });
    const text = await readFile(join(dir, 'pieces', plain.id, 'piece.json'), 'utf8');
    for (const field of ['folder', 'about', 'level', 'recording', 'performance', 'checks'])
      expect(text).not.toContain(`"${field}"`);
  });

  it('survives every other kind of edit', async () => {
    const ref = { file: easy, name: 'Easy version', transpose: 0 };
    const other = { file: full, name: 'full', transpose: 0 };
    const edits: (() => Promise<unknown>)[] = [
      () => repo.updatePiece(id, { transposeFile: { file: easy, transpose: 3 } }),
      () => repo.updatePiece(id, { music: [other, ref] }),
      () => repo.updatePiece(id, { pinned: true }),
      () => repo.updatePiece(id, { title: 'Lagrima', notes: 'slow', tags: ['study'] }),
      () =>
        repo.updatePiece(id, {
          fileSource: { file: easy, source: { url: 'https://example.com/a', rating: null } },
        }),
      () => repo.updatePiece(id, { source: { url: 'https://example.com/b', rating: null } }),
      () => repo.addMusic(id, 'third.mxl', zip),
      () => repo.addTrack(id, 'other.mp3', mp3),
      () => repo.removeFile(id, full),
    ];
    for (const edit of edits) {
      await edit();
      const piece = await repo.getPiece(id);
      expect(piece).toMatchObject({ folder: 'Guitar to piano/Tárrega', about: 'A tear.' });
      expect(piece.music.find((m) => m.file === easy)).toMatchObject(easyFacts);
    }
  });

  it('does not take a level, a recording or checks from a sent list of files', async () => {
    const { music } = await repo.getPiece(id);
    await repo.updatePiece(id, {
      music: music.map((m) => ({ ...m, about: 'smuggled', level: 'hard', checks: [] })),
    });
    expect(await easyVersion()).toMatchObject(easyFacts);
    const plain = (await repo.getPiece(id)).music.find((m) => m.file === full);
    expect(plain).not.toHaveProperty('about');
    expect(plain).not.toHaveProperty('checks');
  });

  it('forgets the recording when its track is removed, and only then', async () => {
    await repo.addTrack(id, 'other.mp3', mp3);
    await repo.removeFile(id, FileName.parse('other.mp3'));
    expect((await easyVersion())?.recording).toBe(recording);
    await repo.removeFile(id, recording);
    const version = await easyVersion();
    expect(version).not.toHaveProperty('recording');
    expect(version).toMatchObject({ level: 'easy', checks });
  });

  it('hands out the performance of a version, but never as a version of its own', async () => {
    const path = await repo.filePath(id, playedBy);
    expect(path).toBe(join(dir, 'pieces', id, 'music', playedBy));
    expect(await readFile(path, 'utf8')).toBe('{"notes":[]}');
    expect((await repo.getPiece(id)).music.map((m) => m.file)).toEqual([easy, full]);
    await expect(repo.removeFile(id, playedBy)).rejects.toThrow();
    await expect(repo.getAnnotations(id, playedBy)).rejects.toThrow();
    await expect(repo.filePath(id, FileName.parse('other.performance.json'))).rejects.toThrow();
  });

  it('removes the performance with its version, unless another version still plays it', async () => {
    const piece = await repo.getPiece(id);
    const shared = piece.music.map((m) => ({ ...m, performance: playedBy }));
    await writeFile(pieceFile(), JSON.stringify({ ...piece, music: shared }));
    await repo.removeFile(id, full);
    const path = await repo.filePath(id, playedBy);
    expect(await readFile(path, 'utf8')).toBe('{"notes":[]}');
    await repo.removeFile(id, easy);
    await expect(readFile(path, 'utf8')).rejects.toThrow();
  });

  it('moves a piece to another folder and out of any folder, and says so', async () => {
    const from = 'Guitar to piano/Tárrega';
    await repo.updatePiece(id, {
      folder: ' Waltzes / Slow ',
      basedOn: { folder: [versionOf(from)] },
    });
    expect((await repo.getPiece(id)).folder).toBe('Waltzes/Slow');
    expect(descriptions.at(-1)).toBe("Move 'Lágrima' to the folder 'Waltzes/Slow'");
    await repo.updatePiece(id, {
      folder: null,
      basedOn: { folder: [versionOf('Waltzes/Slow')] },
    });
    expect(await stored()).not.toHaveProperty('folder');
    expect(descriptions.at(-1)).toBe("Take 'Lágrima' out of its folder");
    await expect(repo.updatePiece(id, { folder: 'a/b/c/d' })).rejects.toThrow();
  });

  it('refuses a folder or a description typed over a newer one, and says what is stored', async () => {
    const stale = [versionOf('older')];
    await expect(
      repo.updatePiece(id, { folder: 'Mine', basedOn: { folder: stale } }),
    ).rejects.toMatchObject({ current: { folder: 'Guitar to piano/Tárrega' } });
    await expect(
      repo.updatePiece(id, { about: 'Mine', basedOn: { about: stale } }),
    ).rejects.toMatchObject({ current: { about: 'A tear.' } });
    await repo.updatePiece(id, { about: null });
    expect(await stored()).not.toHaveProperty('about');
    await expect(
      repo.updatePiece(id, { about: 'Mine', basedOn: { about: stale } }),
    ).rejects.toMatchObject({ current: { about: null } });
    await repo.updatePiece(id, { about: 'Mine', basedOn: { about: [versionOf(null)] } });
    expect((await repo.getPiece(id)).about).toBe('Mine');
  });

  it('moves several versions to another key in one save, and leaves the rest of each alone', async () => {
    const before = await repo.getPiece(id);
    const moved = await repo.updatePiece(id, {
      transposeFiles: [
        { file: easy, transpose: 3 },
        { file: full, transpose: -2 },
      ],
    });
    expect(moved.music).toEqual(
      before.music.map((m) => ({ ...m, transpose: m.file === easy ? 3 : -2 })),
    );
    await expect(
      repo.updatePiece(id, {
        transposeFiles: [
          { file: easy, transpose: 0 },
          { file: 'ghost.mxl', transpose: 1 },
        ],
      }),
    ).rejects.toThrow(/Unknown music file/);
    expect((await repo.getPiece(id)).music.map((m) => m.transpose)).toEqual([3, -2]);
  });

  it('keeps the key the composer wrote a piece in until it is cleared', async () => {
    const originalKey = { fifths: 3, minor: false };
    expect((await repo.updatePiece(id, { originalKey })).originalKey).toEqual(originalKey);
    expect((await repo.updatePiece(id, { pinned: true })).originalKey).toEqual(originalKey);
    await repo.updatePiece(id, { originalKey: null });
    expect(await repo.getPiece(id)).not.toHaveProperty('originalKey');
  });

  it('describes one version and leaves the others, its checks and its key alone', async () => {
    await repo.updatePiece(id, { transposeFile: { file: easy, transpose: 3 } });
    await repo.updatePiece(id, {
      describeFile: {
        file: easy,
        about: 'For a first try.',
        level: 'first',
        basedOn: [versionOf(easyFacts.about)],
      },
    });
    expect(await easyVersion()).toMatchObject({
      ...easyFacts,
      about: 'For a first try.',
      level: 'first',
      transpose: 3,
    });
    expect(descriptions.at(-1)).toBe("Describe easy.mxl in 'Lágrima'");
    await repo.updatePiece(id, { describeFile: { file: easy, level: null } });
    expect(await easyVersion()).toMatchObject({ about: 'For a first try.', checks });
    expect(await easyVersion()).not.toHaveProperty('level');
    await repo.updatePiece(id, { describeFile: { file: easy, about: null } });
    expect(await easyVersion()).not.toHaveProperty('about');
  });

  it('refuses a version description typed over a newer one, and an unknown version', async () => {
    await expect(
      repo.updatePiece(id, {
        describeFile: { file: easy, about: 'Mine', level: 'hard', basedOn: [versionOf('older')] },
      }),
    ).rejects.toMatchObject({
      name: 'ChangedElsewhereError',
      current: { about: easyFacts.about },
    });
    expect(await easyVersion()).toMatchObject(easyFacts);
    await expect(
      repo.updatePiece(id, { describeFile: { file: FileName.parse('ghost.mxl'), level: 'easy' } }),
    ).rejects.toThrow(/Unknown music file/);
  });

  it('puts a new piece straight into a folder', async () => {
    const made = await repo.createPiece({ title: 'Adelita', folder: 'Guitar to piano/Tárrega' });
    expect(Piece.parse(made).folder).toBe('Guitar to piano/Tárrega');
  });
});
