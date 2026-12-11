import { Fingering, HardBits } from '@pcaa/shared';
import { describe, expect, it, vi } from 'vitest';
import { hardBitsOnMusic, hasFingeringOn, readRemovalFacts } from '../src/piece/file-removal.ts';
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

const failing = () => Promise.reject(new Error('502'));

const hardBits = HardBits.parse({
  files: {
    'waltz.mscz': [bit('a'), bit('b')],
    'other.mscz': [bit('c')],
    'empty.mscz': [],
  },
});

const fingering = Fingering.parse({
  files: { 'waltz.mscz': { s0m1t0p60: '1' }, 'other.mscz': {} },
});

describe('what removing a music file takes with it', () => {
  it('counts the hard bits on that file only', () => {
    expect(hardBitsOnMusic(hardBits, 'waltz.mscz')).toBe(2);
    expect(hardBitsOnMusic(hardBits, 'other.mscz')).toBe(1);
    expect(hardBitsOnMusic(hardBits, 'empty.mscz')).toBe(0);
    expect(hardBitsOnMusic(hardBits, 'missing.mscz')).toBe(0);
  });

  it('says a file has fingering only when it holds a finger', () => {
    expect(hasFingeringOn(fingering, 'waltz.mscz')).toBe(true);
    expect(hasFingeringOn(fingering, 'other.mscz')).toBe(false);
    expect(hasFingeringOn(fingering, 'missing.mscz')).toBe(false);
  });

  it('reads both and gives the count and whether there is fingering', async () => {
    const facts = await readRemovalFacts(
      { hardBits: () => Promise.resolve(hardBits), fingering: () => Promise.resolve(fingering) },
      'waltz.mscz',
    );
    expect(facts).toEqual({ hardBits: 2, fingering: true });
  });

  it('keeps what it could read and marks only the failed read as unknown', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const hardBitsDown = await readRemovalFacts(
      { hardBits: failing, fingering: () => Promise.resolve(fingering) },
      'waltz.mscz',
    );
    expect(hardBitsDown).toEqual({ hardBits: null, fingering: true });
    const fingeringDown = await readRemovalFacts(
      { hardBits: () => Promise.resolve(hardBits), fingering: failing },
      'waltz.mscz',
    );
    expect(fingeringDown).toEqual({ hardBits: 2, fingering: null });
    vi.restoreAllMocks();
  });
});

describe('the confirmation for removing a music file', () => {
  const confirm = strings.piece.removeMusicConfirm;

  it('names only the drawings when there are no hard bits and no fingering', () => {
    expect(confirm('Waltz.mscz', 0, false)).toBe(
      '🗑️ Remove “Waltz.mscz” and its drawings? It stays in the GitHub history.',
    );
  });

  it('counts the hard bits, one or many, with everyone’s best speeds', () => {
    expect(confirm('Waltz.mscz', 1, false)).toMatch(
      /its 1 hard bit \(with everyone’s best speed\)/,
    );
    expect(confirm('Waltz.mscz', 3, false)).toMatch(
      /its 3 hard bits \(with everyone’s best speeds\)/,
    );
  });

  it('says the fingering goes too, and lists everything in plain English', () => {
    expect(confirm('Waltz.mscz', 0, true)).toBe(
      '🗑️ Remove “Waltz.mscz” and its drawings and its fingering? It stays in the GitHub history.',
    );
    expect(confirm('Waltz.mscz', 2, true)).toBe(
      '🗑️ Remove “Waltz.mscz” and its drawings, its 2 hard bits (with everyone’s best speeds) and its fingering? It stays in the GitHub history.',
    );
  });

  it('says so when it could not count, and never claims none', () => {
    const unknownBits = confirm('Waltz.mscz', null, false);
    expect(unknownBits).toMatch(/any hard bits it has/);
    expect(unknownBits).toMatch(/could not be counted/);
    expect(unknownBits).not.toMatch(/\b0 hard/);
    const unknownFingering = confirm('Waltz.mscz', 0, null);
    expect(unknownFingering).toMatch(/any fingering it has/);
    expect(unknownFingering).toMatch(/could not be checked/);
    expect(confirm('Waltz.mscz', null, null)).toMatch(
      /any hard bits it has .*could not be counted.* and any fingering it has .*could not be checked/,
    );
  });
});
