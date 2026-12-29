import { describe, expect, it } from 'vitest';
import {
  allFolders,
  foldersAt,
  folderTrail,
  isInside,
  piecesAt,
  readFolderText,
} from '../src/folders.ts';
import { Piece, PiecePatch } from '../src/schemas.ts';

const at = '2026-10-07T12:00:00.000Z';
const oldPiece = {
  id: 'waltz',
  title: 'Waltz',
  artist: 'Trad.',
  tags: [],
  notes: '',
  targetBpm: null,
  scores: [],
  tracks: [{ file: 'waltz.mp3', name: 'Waltz' }],
  music: [{ file: 'waltz.mxl', name: 'Waltz', transpose: 2 }],
  bookmarks: [],
  pinned: false,
  createdAt: at,
  updatedAt: at,
};
const check = {
  on: '2026-12-28',
  by: 'Second Opus review',
  kind: 'agent',
  result: 'fixed',
  note: 'Found five clashes in the left hand; all moved.',
};
const withMusic = (over: Record<string, unknown>) => ({
  ...oldPiece,
  music: [{ ...oldPiece.music[0], ...over }],
});

describe('what a piece can say about its folder and its versions', () => {
  it('reads a piece saved before folders exactly as it was, and adds nothing to it', () => {
    expect(JSON.parse(JSON.stringify(Piece.parse(oldPiece)))).toEqual(oldPiece);
  });

  it('keeps a folder, a description, a level, a recording, a performance and the checks', () => {
    const full = {
      ...withMusic({
        about: 'The whole tune, no big stretches.',
        level: 'easy',
        recording: 'waltz.mp3',
        performance: 'waltz.performance.json',
        checks: [check],
      }),
      folder: 'Guitar to piano/Tárrega',
      about: 'A slow waltz.',
      originalKey: { fifths: 3, minor: false },
    };
    expect(JSON.parse(JSON.stringify(Piece.parse(full)))).toEqual(full);
  });

  it('trims folder names and refuses empty, long or too deep ones', () => {
    const folder = (path: string) => Piece.safeParse({ ...oldPiece, folder: path });
    expect(folder(' Guitar / Tárrega ').data?.folder).toBe('Guitar/Tárrega');
    expect(folder('a/b/c').success).toBe(true);
    expect(folder('x'.repeat(60)).success).toBe(true);
    for (const bad of ['', ' ', 'a//b', '/a', 'a/', 'a/b/c/d', 'x'.repeat(61)])
      expect(folder(bad).success, bad).toBe(false);
  });

  it('refuses an original key with more sharps or flats than there are', () => {
    const key = (originalKey: unknown) => Piece.safeParse({ ...oldPiece, originalKey }).success;
    expect(key({ fifths: -7, minor: true })).toBe(true);
    expect(key({ fifths: 8, minor: false })).toBe(false);
    expect(key({ fifths: 1 })).toBe(false);
  });

  it('refuses a level, a check or a recording it does not know', () => {
    const ok = (over: Record<string, unknown>) => Piece.safeParse(withMusic(over)).success;
    expect(ok({ level: 'expert' })).toBe(false);
    expect(ok({ recording: '../x.mp3' })).toBe(false);
    expect(ok({ performance: '../x.performance.json' })).toBe(false);
    expect(ok({ performance: 'x.performance.json' })).toBe(true);
    expect(ok({ performance: 'x.mxl' })).toBe(false);
    expect(ok({ file: 'x.performance.json' })).toBe(false);
    expect(ok({ recording: 'x.performance.json' })).toBe(false);
    expect(ok({ about: '' })).toBe(false);
    expect(ok({ checks: [{ ...check, on: '28 Dec' }] })).toBe(false);
    expect(ok({ checks: [{ ...check, kind: 'robot' }] })).toBe(false);
    expect(ok({ checks: [{ ...check, result: 'maybe' }] })).toBe(false);
    expect(ok({ checks: Array.from({ length: 20 }, () => check) })).toBe(true);
    expect(ok({ checks: Array.from({ length: 21 }, () => check) })).toBe(false);
  });

  it('lets a patch clear the folder and the description with null', () => {
    expect(PiecePatch.parse({ folder: null, about: null })).toEqual({ folder: null, about: null });
    expect(PiecePatch.safeParse({ describeFile: { file: 'a.mxl', checks: [] } }).success).toBe(
      false,
    );
  });
});

describe('a folder typed by hand', () => {
  it('is tidied up, and nothing typed means no folder', () => {
    expect(readFolderText(' Guitar to piano / Tárrega/ ')).toEqual({
      kind: 'folder',
      path: 'Guitar to piano/Tárrega',
    });
    expect(readFolderText('')).toEqual({ kind: 'none' });
    expect(readFolderText(' / / ')).toEqual({ kind: 'none' });
  });

  it('says what is wrong with one that cannot be saved', () => {
    expect(readFolderText('a/b/c/d')).toEqual({ kind: 'too-deep' });
    expect(readFolderText(`a/${'x'.repeat(61)}`)).toEqual({ kind: 'name-too-long' });
  });
});

describe('the folder tree', () => {
  const pieces = [
    { id: 'loose' },
    { id: 'etude', folder: 'Guitar' },
    { id: 'lagrima', folder: 'Guitar to piano/Tárrega' },
    { id: 'adelita', folder: 'Guitar to piano/Tárrega' },
    { id: 'romance', folder: 'Guitar to piano' },
    { id: 'bach', folder: 'Bach/Suites/First' },
  ];
  const ids = (list: { id: string }[]) => list.map((p) => p.id);

  it('shows the folders of a level with every piece inside them, however deep', () => {
    expect(foldersAt(pieces, '')).toEqual([
      { path: 'Bach', name: 'Bach', pieces: 1 },
      { path: 'Guitar', name: 'Guitar', pieces: 1 },
      { path: 'Guitar to piano', name: 'Guitar to piano', pieces: 3 },
    ]);
    expect(foldersAt(pieces, 'Guitar to piano')).toEqual([
      { path: 'Guitar to piano/Tárrega', name: 'Tárrega', pieces: 2 },
    ]);
    expect(foldersAt(pieces, 'Bach')).toEqual([{ path: 'Bach/Suites', name: 'Suites', pieces: 1 }]);
    expect(foldersAt(pieces, 'Guitar')).toEqual([]);
  });

  it('shows only the pieces that are at a level', () => {
    expect(ids(piecesAt(pieces, ''))).toEqual(['loose']);
    expect(ids(piecesAt(pieces, 'Guitar to piano'))).toEqual(['romance']);
    expect(ids(piecesAt(pieces, 'Bach'))).toEqual([]);
  });

  it('does not take a folder for its neighbour with a longer name', () => {
    expect(isInside({ folder: 'Guitar to piano' }, 'Guitar')).toBe(false);
    expect(isInside({ folder: 'Guitar/Solo' }, 'Guitar')).toBe(true);
    expect(isInside({}, 'Guitar')).toBe(false);
    expect(isInside({}, '')).toBe(true);
  });

  it('lists every folder once, with the ones above it, and the way back from one', () => {
    expect(allFolders(pieces)).toEqual([
      'Bach',
      'Bach/Suites',
      'Bach/Suites/First',
      'Guitar',
      'Guitar to piano',
      'Guitar to piano/Tárrega',
    ]);
    expect(folderTrail('Bach/Suites')).toEqual([
      { name: 'Bach', path: 'Bach' },
      { name: 'Suites', path: 'Bach/Suites' },
    ]);
    expect(folderTrail('')).toEqual([]);
  });
});
