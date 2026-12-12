import { BestMark } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { bitHistory, localDay, spotHistory } from '../src/practice/stats.ts';

const KEY = 'etude/etude.pdf/m1';
const BIT = 'etude/a.mscz/b1';

const at = (day: number, hour = 9, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString();

let serial = 0;
const nextId = (): string => `best-${String((serial += 1))}`;

const spot = (iso: string, bpm: number, key = KEY): BestMark =>
  BestMark.parse({ kind: 'best', id: nextId(), pieceId: 'etude', startedAt: iso, key, bpm });
const bit = (iso: string, speed: number, hand?: 'both' | 'right' | 'left', key = BIT): BestMark =>
  BestMark.parse({
    kind: 'best',
    id: nextId(),
    pieceId: 'etude',
    startedAt: iso,
    key,
    speed,
    ...(hand ? { hand } : {}),
  });

describe('a hard spot’s tempo history: the best for each day', () => {
  it('is empty when nothing was ever beaten', () => {
    expect(spotHistory([], KEY)).toEqual({ points: [], bests: 0 });
  });

  it('is one point for a day with one new best', () => {
    expect(spotHistory([spot(at(10), 60)], KEY)).toEqual({
      points: [{ day: localDay(at(10)), bpm: 60 }],
      bests: 1,
    });
  });

  it('keeps the highest of the day when it was beaten twice, and counts both bests', () => {
    const marks = [spot(at(10, 9), 60), spot(at(10, 9, 30), 70), spot(at(10, 10), 65)];

    expect(spotHistory(marks, KEY)).toEqual({
      points: [{ day: localDay(at(10)), bpm: 70 }],
      bests: 3,
    });
  });

  it('is one point for each day, oldest first, whatever order the lines came in', () => {
    const marks = [spot(at(12), 90), spot(at(10), 60), spot(at(11), 75), spot(at(11, 17), 80)];

    expect(spotHistory(marks, KEY).points).toEqual([
      { day: localDay(at(10)), bpm: 60 },
      { day: localDay(at(11)), bpm: 80 },
      { day: localDay(at(12)), bpm: 90 },
    ]);
  });

  it('leaves a day out when nothing was beaten on it, rather than drawing a flat stretch', () => {
    const points = spotHistory([spot(at(1), 50), spot(at(20), 70)], KEY).points;

    expect(points.map((p) => p.day)).toEqual([localDay(at(1)), localDay(at(20))]);
  });

  it('ignores the lines of other spots and other pieces’ keys', () => {
    const marks = [
      spot(at(10), 60),
      spot(at(10), 99, 'etude/etude.pdf/m2'),
      spot(at(11), 99, 'other/etude.pdf/m1'),
    ];

    expect(spotHistory(marks, KEY)).toEqual({
      points: [{ day: localDay(at(10)), bpm: 60 }],
      bests: 1,
    });
  });

  it('ignores a hard bit’s lines even when the key is the same', () => {
    expect(spotHistory([bit(at(10), 0.8, 'both', KEY)], KEY)).toEqual({ points: [], bests: 0 });
  });

  it('reads each line’s own local day, so a late evening and an early morning are two days', () => {
    const marks = [spot(at(10, 23, 50), 60), spot(at(11, 0, 10), 65)];

    expect(spotHistory(marks, KEY).points.map((p) => p.bpm)).toEqual([60, 65]);
  });
});

describe('a hard bit’s history: the best speed for each day, in whole-and-tenth percent', () => {
  it('turns a speed into a percent without a floating-point tail', () => {
    expect(bitHistory([bit(at(10), 0.65)], BIT).points).toEqual([
      { day: localDay(at(10)), bpm: 65 },
    ]);
    expect(bitHistory([bit(at(10), 0.7)], BIT).points[0]?.bpm).toBe(70);
    expect(bitHistory([bit(at(10), 0.575)], BIT).points[0]?.bpm).toBe(57.5);
  });

  it('keeps the highest speed of the day and one point for each day', () => {
    const marks = [bit(at(10), 0.6), bit(at(10, 15), 0.72), bit(at(11), 0.8)];

    expect(bitHistory(marks, BIT)).toEqual({
      points: [
        { day: localDay(at(10)), bpm: 72 },
        { day: localDay(at(11)), bpm: 80 },
      ],
      bests: 3,
    });
  });

  it('plots both hands together and leaves the single-hand bests out, counting only what it plots', () => {
    const marks = [
      bit(at(10), 0.6, 'both'),
      bit(at(10, 12), 0.9, 'right'),
      bit(at(11), 0.95, 'left'),
      bit(at(12), 0.7),
    ];

    expect(bitHistory(marks, BIT)).toEqual({
      points: [
        { day: localDay(at(10)), bpm: 60 },
        { day: localDay(at(12)), bpm: 70 },
      ],
      bests: 2,
    });
  });

  it('ignores other bits, and a hard spot’s tempo lines', () => {
    const marks = [
      bit(at(10), 0.6),
      bit(at(10), 0.99, 'both', 'etude/a.mscz/b2'),
      spot(at(11), 90, BIT),
    ];

    expect(bitHistory(marks, BIT)).toEqual({
      points: [{ day: localDay(at(10)), bpm: 60 }],
      bests: 1,
    });
  });
});
