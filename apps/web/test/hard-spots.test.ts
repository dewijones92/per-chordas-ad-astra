import { Piece } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import {
  holdsSpotData,
  isHardSpot,
  linkedSpotOf,
  parseSpotTempo,
  spotLinkOf,
  spotsOnScore,
} from '../src/piece/hard-spots.ts';
import { strings } from '../src/strings.ts';

const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  bookmarks: [
    { id: 'm1', name: 'Bars 17-32', score: 'etude.pdf', page: 2, y: 100, targetBpm: 100 },
    { id: 'm2', name: 'Coda', score: 'etude.pdf', page: 3, y: 10 },
    { id: 'm3', name: 'Other file', score: 'other.pdf', page: 1, y: 0 },
  ],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

describe('parseSpotTempo', () => {
  it('reads a whole tempo, rounding a fraction, and treats an empty answer as clearing', () => {
    expect(parseSpotTempo('90')).toEqual({ kind: 'tempo', bpm: 90 });
    expect(parseSpotTempo(' 87.6 ')).toEqual({ kind: 'tempo', bpm: 88 });
    expect(parseSpotTempo('')).toEqual({ kind: 'empty' });
    expect(parseSpotTempo('   ')).toEqual({ kind: 'empty' });
  });

  it('refuses words and tempos outside 20 to 400', () => {
    for (const text of ['fast', '19', '401', '-5', '90 bpm', 'NaN', 'Infinity']) {
      expect(parseSpotTempo(text)).toEqual({ kind: 'invalid' });
    }
    expect(parseSpotTempo('20')).toEqual({ kind: 'tempo', bpm: 20 });
    expect(parseSpotTempo('400')).toEqual({ kind: 'tempo', bpm: 400 });
  });
});

describe('hard spot links', () => {
  it('reads a spot and its file from the address, and nothing when either is missing', () => {
    expect(spotLinkOf('spot=m1&file=etude.pdf')).toEqual({ spot: 'm1', file: 'etude.pdf' });
    expect(spotLinkOf('spot=b+1&file=a+b.pdf')).toEqual({ spot: 'b 1', file: 'a b.pdf' });
    expect(spotLinkOf('spot=m1')).toBeNull();
    expect(spotLinkOf('bit=b1&file=a.mscz')).toBeNull();
    expect(spotLinkOf('')).toBeNull();
  });

  it('finds the bookmark on that file only', () => {
    expect(linkedSpotOf(piece, { spot: 'm1', file: 'etude.pdf' })?.name).toBe('Bars 17-32');
    expect(linkedSpotOf(piece, { spot: 'm1', file: 'other.pdf' })).toBeNull();
    expect(linkedSpotOf(piece, { spot: 'gone', file: 'etude.pdf' })).toBeNull();
    expect(linkedSpotOf(piece, null)).toBeNull();
  });
});

describe('isHardSpot', () => {
  it('is true only for a bookmark that has a target tempo', () => {
    expect(piece.bookmarks.map(isHardSpot)).toEqual([true, false, false]);
  });
});

describe('what deleting a bookmark or a score takes with it', () => {
  it('holds spot data for a bookmark with a target or a best, and not for a plain one', () => {
    const withBest = Piece.parse({
      id: 'etude',
      title: 'Etude',
      bookmarks: [
        { id: 'a', name: 'A', score: 'etude.pdf', page: 1, y: 0, bestBpm: 80 },
        { id: 'b', name: 'B', score: 'etude.pdf', page: 1, y: 0 },
      ],
      createdAt: '2026-10-07T12:00:00.000Z',
      updatedAt: '2026-10-07T12:00:00.000Z',
    });
    expect([...piece.bookmarks, ...withBest.bookmarks].map(holdsSpotData)).toEqual([
      true,
      false,
      false,
      true,
      false,
    ]);
  });

  it('counts the hard spots on one score only', () => {
    expect(spotsOnScore(piece.bookmarks, 'etude.pdf')).toBe(1);
    expect(spotsOnScore(piece.bookmarks, 'other.pdf')).toBe(0);
    expect(spotsOnScore(piece.bookmarks, 'missing.pdf')).toBe(0);
  });

  it('says in the remove confirmation that hard spots go too, and only when there are some', () => {
    expect(strings.piece.removeConfirm('Etude.pdf', true, 0)).not.toMatch(/hard spot/);
    expect(strings.piece.removeConfirm('Etude.pdf', true)).not.toMatch(/hard spot/);
    expect(strings.piece.removeConfirm('Etude.pdf', true, 1)).toMatch(/1 hard spot, .*best/);
    expect(strings.piece.removeConfirm('Etude.pdf', true, 3)).toMatch(/3 hard spots, .*bests/);
  });
});
