import { makeMscx, PIANO_WALTZ } from '@pcaa/fixtures';
import type { HardBit } from '@pcaa/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseScoreText } from '../src/music/load.ts';
import { buildPerformance, type PerfBar } from '../src/music/performance.ts';
import { placeHardBits, reportPlaces } from '../src/music/place-hard-bits.ts';

const waltz = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50'))).bars;

const bit = (over: Partial<HardBit>): HardBit => ({
  id: 'b1',
  name: 'The run',
  from: 0,
  to: 0,
  fromBar: 1,
  toBar: 1,
  bestSpeed: 0.6,
  ...over,
});

const barsOf = (numbers: readonly number[], beats = 4, measures?: readonly number[]): PerfBar[] =>
  numbers.map((number, i) => ({
    measure: measures?.[i] ?? i,
    number,
    start: i,
    end: i + 1,
    beats,
  }));

const placeOf = (bars: readonly PerfBar[], saved: HardBit) => {
  const { bits, lost } = placeHardBits(bars, [saved]);
  if (lost.length > 0) return 'lost';
  return bits.map((b) => [b.from, b.to]).at(0);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('where a saved hard bit is now', () => {
  it('stays where it was saved while the bars there still have the numbers it names', () => {
    const saved = bit({ from: 2, to: 3, fromBar: 1, toBar: 3 });
    const placed = placeHardBits(waltz, [saved]);
    expect(placed).toEqual({ bits: [saved], moved: [], lost: [] });
    expect(placed.bits[0]).toBe(saved);
  });

  it('moves to the bars it names when the play order changed, and leaves the saved bit alone', () => {
    const saved = bit({ from: 2, to: 2, fromBar: 3, toBar: 3 });
    const { bits, moved, lost } = placeHardBits(waltz, [saved]);
    expect(bits).toEqual([{ ...saved, from: 3, to: 3 }]);
    expect(moved).toEqual([{ bit: saved, to: { from: 3, to: 3 } }]);
    expect(lost).toEqual([]);
    expect(saved).toMatchObject({ from: 2, to: 2 });
  });

  it('takes the nearest pass when every pass plays the same written bars', () => {
    const bars = barsOf([1, 2, 3, 1, 2, 3, 4], 4, [0, 1, 2, 0, 1, 2, 3]);
    expect(placeOf(bars, bit({ from: 5, to: 6, fromBar: 2, toBar: 3 }))).toEqual([4, 5]);
    expect(placeOf(bars, bit({ from: 0, to: 1, fromBar: 2, toBar: 3 }))).toEqual([1, 2]);
  });

  it('follows a passage that got shorter when only one place fits', () => {
    const withoutItsRepeat = barsOf([1, 2, 3]);
    const saved = bit({ from: 0, to: 3, fromBar: 1, toBar: 3 });
    expect(placeOf(withoutItsRepeat, saved)).toEqual([0, 2]);
  });

  it('is lost when a bar it names is not in the score any more', () => {
    expect(placeOf(waltz, bit({ fromBar: 9, toBar: 9 }))).toBe('lost');
    expect(placeOf(waltz, bit({ from: 40, to: 41, fromBar: 1, toBar: 9 }))).toBe('lost');
  });

  it('is lost when different written bars share the number, as after a section break', () => {
    const bars = barsOf([1, 2, 3, 1, 2, 3]);
    expect(placeOf(bars, bit({ from: 0, to: 0, fromBar: 2, toBar: 2 }))).toBe('lost');
    expect(placeOf(bars, bit({ from: 4, to: 4, fromBar: 2, toBar: 2 }))).toEqual([4, 4]);
  });

  it('does not take a pickup for bar 1 once the bit has to be looked for', () => {
    const bars = barsOf([1, 1, 2, 3]);
    expect(placeOf(bars, bit({ from: 2, to: 2, fromBar: 1, toBar: 1 }))).toBe('lost');
    expect(placeOf(bars, bit({ from: 1, to: 1, fromBar: 1, toBar: 1 }))).toEqual([1, 1]);
  });

  it('takes a beat-level bit only to bars that have those beats', () => {
    const late = bit({ from: 0, to: 0, fromBar: 2, toBar: 2, fromBeat: 1, toBeat: 4 });
    expect(placeOf(barsOf([1, 2, 3], 4), late)).toEqual([1, 1]);
    expect(placeOf(barsOf([1, 2, 3], 3), late)).toBe('lost');
    expect(placeOf(barsOf([1, 2, 3], 3), { ...late, fromBeat: 2, toBeat: 2 })).toBe('lost');
    const { bits } = placeHardBits(barsOf([1, 2, 3], 4), [late]);
    expect(bits[0]).toMatchObject({ fromBeat: 1, toBeat: 4 });
  });

  it('leaves every bit as saved until the score has been read', () => {
    const saved = [bit({ fromBar: 9, toBar: 9 })];
    expect(placeHardBits(undefined, saved)).toEqual({ bits: saved, moved: [], lost: [] });
  });
});

describe('the log line for a hard bit that points at other bars', () => {
  it('is written for a moved bit and for a lost one, and not for one in its place', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const placed = placeHardBits(waltz, [
      bit({ id: 'here' }),
      bit({ id: 'moved', from: 2, to: 2, fromBar: 3, toBar: 3 }),
      bit({ id: 'gone', from: 9, to: 9, fromBar: 9, toBar: 9 }),
    ]);

    reportPlaces('waltz.mscz', waltz, placed);

    expect(info).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^dewidebug /), {
      file: 'waltz.mscz',
      bit: 'moved',
      savedBars: [3, 3],
      savedPlace: [2, 2],
      barsThereNow: [1, 1],
      usedPlace: [3, 3],
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^dewidebug /),
      expect.objectContaining({ bit: 'gone', barsThereNow: [null, null] }),
    );
  });
});
