import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { emptyResume } from '../src/resume.ts';
import {
  NotALibraryError,
  ownLibrary,
  unzipLibrary,
  zipLibrary,
  type StoredEntry,
} from '../src/store/library-zip.ts';
import { personOf } from '../src/store/person.ts';

const owner = personOf('dewi@example.com', 'dewi');
const wife = personOf('wife@example.com', 'dewi');

const at = '2026-12-01T10:00:00.000Z';
const cold = (speed: number) => ({ day: '2026-12-01', at, speed, hand: 'both' as const });
const hardBits = {
  files: {
    'waltz.mscz': [
      {
        id: 'b1',
        name: 'The run',
        from: 11,
        to: 15,
        fromBar: 12,
        toBar: 16,
        bestSpeed: 0.6,
        best: { wife: 0.45 },
        bestHand: { right: 0.8 },
        bestHandBy: { wife: { left: 0.5 } },
        cold: cold(0.55),
        coldBy: { wife: cold(0.4) },
      },
    ],
  },
};
const piece = {
  id: 'waltz',
  title: 'Waltz',
  bookmarks: [
    {
      id: 'm1',
      name: 'Bridge',
      score: 'waltz.pdf',
      page: 2,
      y: 100,
      targetBpm: 120,
      bestBpm: 90,
      best: { wife: 70 },
    },
  ],
  createdAt: at,
  updatedAt: at,
};
const log = [
  { id: 's1', pieceId: 'waltz', startedAt: at, durationSec: 60, bpm: null, note: 'mine' },
  {
    id: 's2',
    pieceId: 'waltz',
    startedAt: at,
    durationSec: 90,
    bpm: null,
    note: 'hers',
    who: 'wife',
  },
]
  .map((line) => `${JSON.stringify(line)}\n`)
  .join('');
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);

const repo: StoredEntry[] = [
  { path: 'pieces/waltz/piece.json', kind: 'text', text: JSON.stringify(piece) },
  { path: 'pieces/waltz/hard-bits.json', kind: 'text', text: JSON.stringify(hardBits) },
  { path: 'pieces/waltz/scores/waltz.pdf', kind: 'bytes', bytes: pdf },
  { path: 'log/2026/12.jsonl', kind: 'text', text: log },
  { path: 'settings.json', kind: 'text', text: '{"metronome":{}}\n' },
  { path: '.gitignore', kind: 'text', text: '.state/\n' },
  { path: '.state/resume-wife.json', kind: 'text', text: '{}' },
  { path: '.git/HEAD', kind: 'text', text: 'ref: refs/heads/main\n' },
];

const textAt = (entries: StoredEntry[], path: string): string => {
  const entry = entries.find((e) => e.path === path);
  if (entry?.kind !== 'text') throw new Error(`no text at ${path}`);
  return entry.text;
};
const jsonAt = (entries: StoredEntry[], path: string): unknown => JSON.parse(textAt(entries, path));
const logAt = (entries: StoredEntry[]) =>
  textAt(entries, 'log/2026/12.jsonl')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe('one person’s copy of the shared library', () => {
  it('gives the owner the shared files with only the owner’s bests, cold tries, log and place', () => {
    const resume = { ...emptyResume(), lastPath: { path: '/pieces/waltz', at: 1 } };
    const mine = ownLibrary(owner, repo, resume);

    expect(mine.map((e) => e.path).sort()).toEqual([
      'log/2026/12.jsonl',
      'pieces/waltz/hard-bits.json',
      'pieces/waltz/piece.json',
      'pieces/waltz/scores/waltz.pdf',
      'resume.json',
      'settings.json',
    ]);
    const bit = (jsonAt(mine, 'pieces/waltz/hard-bits.json') as typeof hardBits).files[
      'waltz.mscz'
    ][0];
    expect(bit).toMatchObject({ bestSpeed: 0.6, bestHand: { right: 0.8 }, cold: { speed: 0.55 } });
    expect(bit).not.toHaveProperty('best');
    expect(bit).not.toHaveProperty('bestHandBy');
    expect(bit).not.toHaveProperty('coldBy');
    const mark = (jsonAt(mine, 'pieces/waltz/piece.json') as typeof piece).bookmarks[0];
    expect(mark).toMatchObject({ bestBpm: 90, targetBpm: 120 });
    expect(mark).not.toHaveProperty('best');
    expect(logAt(mine).map((l) => l['note'])).toEqual(['mine']);
    expect(jsonAt(mine, 'resume.json')).toMatchObject({ lastPath: { path: '/pieces/waltz' } });
    expect(mine.find((e) => e.path.endsWith('.pdf'))).toEqual(repo[2]);
  });

  it('turns a second person’s own bests, cold tries and log lines into a single-person library of their own', () => {
    const hers = ownLibrary(wife, repo, emptyResume());

    const bit = (jsonAt(hers, 'pieces/waltz/hard-bits.json') as typeof hardBits).files[
      'waltz.mscz'
    ][0];
    expect(bit).toMatchObject({ bestSpeed: 0.45, bestHand: { left: 0.5 }, cold: { speed: 0.4 } });
    expect(bit).not.toHaveProperty('best');
    expect(bit).not.toHaveProperty('bestHandBy');
    expect(bit).not.toHaveProperty('coldBy');
    const mark = (jsonAt(hers, 'pieces/waltz/piece.json') as typeof piece).bookmarks[0];
    expect(mark).toMatchObject({ bestBpm: 70, targetBpm: 120 });
    expect(mark).not.toHaveProperty('best');
    expect(logAt(hers)).toEqual([
      { id: 's2', pieceId: 'waltz', startedAt: at, durationSec: 90, bpm: null, note: 'hers' },
    ]);
  });

  it('leaves out a month of the log with no lines of that person’s', () => {
    const onlyMine: StoredEntry[] = [
      repo[0]!,
      {
        path: 'log/2026/11.jsonl',
        kind: 'text',
        text: `${JSON.stringify({ id: 's9', note: 'mine' })}\n`,
      },
    ];

    expect(ownLibrary(wife, onlyMine, emptyResume()).map((e) => e.path)).toEqual([
      'pieces/waltz/piece.json',
      'resume.json',
    ]);
  });
});

describe('the library zip', () => {
  it('reads back exactly what was zipped, text as text and files as bytes', () => {
    const mine = ownLibrary(owner, repo, emptyResume());

    expect(unzipLibrary(zipLibrary(mine))).toEqual(mine);
  });

  it('carries the performance of a version, whoever takes a copy', () => {
    const performance: StoredEntry = {
      path: 'pieces/waltz/music/waltz.performance.json',
      kind: 'text',
      text: '{"format":"pcaa-performance"}\n',
    };
    for (const person of [owner, wife]) {
      const copy = unzipLibrary(
        zipLibrary(ownLibrary(person, [...repo, performance], emptyResume())),
      );
      expect(copy).toContainEqual(performance);
    }
  });

  it('reads a zip with the whole library in one folder, as GitHub downloads a repository', () => {
    const zip = zipSync({
      'per-chordas-ad-astra-data-main/pieces/waltz/piece.json': strToU8(JSON.stringify(piece)),
      'per-chordas-ad-astra-data-main/.gitignore': strToU8('.state/\n'),
      'per-chordas-ad-astra-data-main/settings.json': strToU8('{}'),
    });

    expect(unzipLibrary(zip).map((e) => e.path)).toEqual([
      'pieces/waltz/piece.json',
      'settings.json',
    ]);
  });

  it('skips paths that climb out of the library or are hidden', () => {
    const zip = zipSync({
      'pieces/waltz/piece.json': strToU8(JSON.stringify(piece)),
      'pieces/../../evil.json': strToU8('{}'),
      '.state/resume.json': strToU8('{}'),
    });

    expect(unzipLibrary(zip).map((e) => e.path)).toEqual(['pieces/waltz/piece.json']);
  });

  it('says a file that is not a zip, or a zip with no pieces, is not a library', () => {
    expect(() => unzipLibrary(strToU8('hello'))).toThrow(NotALibraryError);
    expect(() => unzipLibrary(zipSync({ 'notes.txt': strToU8('hi') }))).toThrow(/holds no pieces/);
  });
});
