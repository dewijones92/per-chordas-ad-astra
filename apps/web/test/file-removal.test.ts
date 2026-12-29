import {
  Annotations,
  Fingering,
  HandMoves,
  HardBits,
  Loops,
  Piece,
  type FileKind,
} from '@pcaa/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  readRemovalFacts,
  runRemoval,
  type RemovalFacts,
  type RemovalReads,
  type RemovalStatus,
  type RemovalSteps,
} from '../src/piece/file-removal.ts';
import { strings } from '../src/strings.ts';

const bit = (id: string) => ({
  id,
  name: id,
  from: 0,
  to: 4,
  fromBar: 0,
  toBar: 1,
  bestSpeed: 0,
});

const loop = (id: string) => ({ id, name: id, startSec: 0, endSec: 1, rate: 1 });

const stamp = (id: string) => ({
  id,
  kind: 'stamp',
  colour: '#c0392b',
  glyph: 'T',
  x: 1,
  y: 1,
  size: 20,
});

const marks = (pages: Record<string, unknown[]>, turns: Record<string, number> = {}) =>
  Annotations.parse({ version: 1, pages, turns });

const failing = () => Promise.reject(new Error('502'));

const source = { name: 'MuseScore', url: 'https://example.com/score' };

const piece = Piece.parse({
  id: 'waltz',
  title: 'Waltz',
  scores: [
    { file: 'full.pdf', name: 'Full', source },
    { file: 'bare.pdf', name: 'Bare' },
  ],
  tracks: [
    { file: 'full.wav', name: 'Full' },
    { file: 'bare.wav', name: 'Bare' },
  ],
  music: [
    { file: 'full.mscz', name: 'Full', transpose: -3, source },
    { file: 'bare.mscz', name: 'Bare' },
  ],
  bookmarks: [
    { id: 'm1', name: 'Run', score: 'full.pdf', page: 1, y: 0, targetBpm: 100 },
    { id: 'm2', name: 'Coda', score: 'full.pdf', page: 2, y: 0 },
    { id: 'm3', name: 'Trio', score: 'full.pdf', page: 3, y: 0 },
  ],
  pageBars: { 'full.pdf': { '1': 20 } },
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const reads: RemovalReads = {
  getPiece: () => Promise.resolve(piece),
  getAnnotations: (_id, file, layer = 'notation') => {
    if (file === 'full.pdf')
      return Promise.resolve(marks({ '1': [stamp('a')], '2': [] }, { '1': 90, '2': 0 }));
    if (file === 'full.mscz' && layer === 'falling')
      return Promise.resolve(marks({ '1': [stamp('b')] }));
    return Promise.resolve(marks({ '1': [] }, { '1': 0 }));
  },
  getLoops: () => Promise.resolve(Loops.parse({ tracks: { 'full.wav': [loop('a'), loop('b')] } })),
  getHardBits: () =>
    Promise.resolve(
      HardBits.parse({ files: { 'full.mscz': [bit('a'), bit('b')], 'bare.mscz': [] } }),
    ),
  getFingering: () =>
    Promise.resolve(
      Fingering.parse({ files: { 'full.mscz': { s0m1t0p60: '1' }, 'bare.mscz': {} } }),
    ),
  getHands: () =>
    Promise.resolve(HandMoves.parse({ files: { 'full.mscz': { s0m1t0p60: 'left' } } })),
};

const asked = async (file: string, using: RemovalReads = reads): Promise<string> => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const facts = await readRemovalFacts(using, piece.id, file);
  vi.restoreAllMocks();
  return strings.piece.removeConfirm(file, facts, true);
};

describe('the question before a file is removed', () => {
  it('names everything saved on a music file, its hand moves and the drawings on its falling notes too', async () => {
    expect(await asked('full.mscz')).toBe(
      '🗑️ Remove “full.mscz” and its drawings, its 2 hard bits (with everyone’s best speeds), its fingering, its hand moves, its key change and its source link? It stays in the GitHub history.',
    );
  });

  it('names everything saved on a PDF, its plain bookmarks, turned pages and bars per page too', async () => {
    expect(await asked('full.pdf')).toBe(
      '🗑️ Remove “full.pdf” and its drawings, its turned pages, its 1 hard spot (with its target tempo and everyone’s best), its 2 bookmarks, its bars per page and its source link? It stays in the GitHub history.',
    );
  });

  it('says what is written about a version, and which versions a track is the recording of', async () => {
    const described = Piece.parse({
      ...piece,
      music: [
        {
          file: 'full.mscz',
          name: 'Full',
          level: 'hard',
          recording: 'bare.wav',
          performance: 'full.performance.json',
        },
        { file: 'bare.mscz', name: 'Bare' },
      ],
    });
    const using = { ...reads, getPiece: () => Promise.resolve(described) };
    expect(await asked('full.mscz', using)).toContain('what is written about it');
    expect(await asked('full.mscz', using)).toContain('its note-by-note performance');
    expect(await asked('bare.mscz', using)).not.toContain('what is written about it');
    expect(await asked('bare.wav', using)).toBe(
      '🗑️ Remove “bare.wav” and its place as the recording of 1 version? It stays in the GitHub history.',
    );
  });

  it('names the saved loops of an audio track', async () => {
    expect(await asked('full.wav')).toBe(
      '🗑️ Remove “full.wav” and its 2 saved loops? It stays in the GitHub history.',
    );
  });

  it.each<[FileKind, string]>([
    ['scores', 'bare.pdf'],
    ['tracks', 'bare.wav'],
    ['music', 'bare.mscz'],
  ])('names nothing when nothing is saved on the file (%s)', async (_kind, file) => {
    expect(await asked(file)).toBe(`🗑️ Remove “${file}”? It stays in the GitHub history.`);
  });

  it('says what it could not check, still names the rest, and never claims there is none', async () => {
    const down: RemovalReads = { ...reads, getHardBits: failing, getHands: failing };
    const question = await asked('full.mscz', down);
    expect(question).toContain('its drawings, its fingering');
    expect(question).toContain(
      'any hard bits and hand moves it has (this could not be checked just now)',
    );
    expect(await asked('bare.mscz', down)).toContain('any hard bits and hand moves it has');
  });

  it('does not count on the drawings when only one of the two layers could be read', async () => {
    const fallingDown: RemovalReads = {
      ...reads,
      getAnnotations: (id, file, layer) =>
        layer === 'falling' ? failing() : reads.getAnnotations(id, file, layer),
    };
    expect(await asked('bare.mscz', fallingDown)).toContain('any drawings it has');
  });

  it.each<[RemovalFacts, string]>([
    [{ hardBits: 1 }, 'its 1 hard bit (with everyone’s best speed)'],
    [{ loops: 1 }, 'its 1 saved loop'],
    [{ bookmarks: 1 }, 'its 1 bookmark'],
    [{ hardSpots: 3 }, 'its 3 hard spots (with their target tempos and everyone’s bests)'],
  ])('counts one and many in plain English (%o)', (facts, words) => {
    expect(strings.piece.removeConfirm('Waltz', facts, true)).toBe(
      `🗑️ Remove “Waltz” and ${words}? It stays in the GitHub history.`,
    );
  });
});

describe('where no history is kept', () => {
  it('no question promises one, and each says it cannot be undone', () => {
    const questions = [
      strings.piece.removeConfirm('Waltz.pdf', { drawings: 1 }, false),
      strings.piece.deleteSpotConfirm('Bars 17-32', false),
      strings.piece.deleteConfirm('Waltz', false),
    ];
    for (const question of questions) {
      expect(question).toContain('cannot be undone');
      expect(question).not.toContain('GitHub');
    }
  });
});

describe('removing a file shows what happens, and why when it fails', () => {
  const steps = (
    overrides: Partial<RemovalSteps<string>> = {},
  ): { seen: RemovalStatus[]; run: () => Promise<string | null> } => {
    const seen: RemovalStatus[] = [];
    return {
      seen,
      run: () =>
        runRemoval<string>({
          file: 'waltz.mscz',
          ask: () => Promise.resolve('sure?'),
          confirm: () => true,
          remove: () => Promise.resolve('the piece without it'),
          report: (status) => {
            seen.push(status);
          },
          ...overrides,
        }),
    };
  };

  it('checks, removes, then goes quiet, and hands back what the server answered', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { seen, run } = steps();
    expect(await run()).toBe('the piece without it');
    expect(seen).toEqual([{ kind: 'checking' }, { kind: 'removing' }, { kind: 'idle' }]);
  });

  it('removes nothing and goes quiet when the question is declined', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const remove = vi.fn(() => Promise.resolve('never'));
    const { seen, run } = steps({ confirm: () => false, remove });
    expect(await run()).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(seen).toEqual([{ kind: 'checking' }, { kind: 'idle' }]);
  });

  it('says why when the server refuses, and does not throw', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { seen, run } = steps({ remove: () => Promise.reject(new Error('disk full')) });
    expect(await run()).toBeNull();
    expect(seen).toEqual([
      { kind: 'checking' },
      { kind: 'removing' },
      { kind: 'failed', why: 'disk full' },
    ]);
  });

  it('says why when the question could not even be put, and removes nothing', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const remove = vi.fn(() => Promise.resolve('never'));
    const { seen, run } = steps({ ask: () => Promise.reject(new Error('offline')), remove });
    expect(await run()).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(seen).toEqual([{ kind: 'checking' }, { kind: 'failed', why: 'offline' }]);
  });

  it('words the failure with the file and the reason', () => {
    expect(strings.piece.removeFileFailed('Waltz.mscz', 'disk full')).toBe(
      '❌ Could not remove “Waltz.mscz”: disk full',
    );
  });
});
