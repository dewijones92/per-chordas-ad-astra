import { describe, expect, it } from 'vitest';
import {
  barBadness,
  heatLevel,
  isClean,
  nextHeat,
  passAccuracy,
  raisesBest,
  timingBias,
  worstRun,
  type Judgement,
} from '../src/music/pass-record.ts';
import type { PerfNote } from '../src/music/performance.ts';

const judgement = (grade: Judgement['grade']): Judgement => ({
  at: 0,
  note: null,
  pitch: 60,
  grade,
  offsetMs: null,
  wrongs: 0,
  waitedMs: 0,
});

const pass = (...grades: Judgement['grade'][]) => ({ judgements: grades.map(judgement) });

describe('how well a pass went', () => {
  it('counts perfect, early and late as hits, and misses and wrong presses against', () => {
    expect(passAccuracy(pass('perfect', 'early', 'late', 'missed'))).toBe(0.75);
    expect(passAccuracy(pass('perfect', 'perfect', 'wrong', 'missed'))).toBe(0.5);
  });

  it('is zero for a pass nothing was judged in', () => {
    expect(passAccuracy(pass())).toBe(0);
  });

  it('is clean at or above the threshold, never when nothing was judged', () => {
    const nineOfTen = pass(...Array<Judgement['grade']>(9).fill('perfect'), 'missed');
    expect(isClean(nineOfTen, 0.9)).toBe(true);
    expect(isClean(nineOfTen, 0.95)).toBe(false);
    expect(isClean(pass(), 0.5)).toBe(false);
  });
});

describe('which passes may raise a best speed', () => {
  it('lets every pass through except one played on any key', () => {
    expect(raisesBest({})).toBe(true);
    expect(raisesBest({ anyKey: false })).toBe(true);
    expect(raisesBest({ anyKey: true })).toBe(false);
  });
});

const noteAt = (pitch: number): PerfNote => ({
  pitch,
  start: 0,
  end: 0.5,
  bar: 0,
  velocity: 90,
  staff: 0,
  grace: false,
});
const LEFT = noteAt(40);
const RIGHT = noteAt(72);
const timed = (
  offsetMs: number | null,
  note: PerfNote | null = null,
  grade: Judgement['grade'] = 'perfect',
): Judgement => ({ ...judgement(grade), note, offsetMs });
const timedRun = (offsets: readonly number[], note: PerfNote | null = null) =>
  offsets.map((o) => timed(o, note));
const sideByPitch = (n: PerfNote) => (n.pitch < 60 ? ('left' as const) : ('right' as const));

describe('the timing bias', () => {
  it('is the median of the hits in real milliseconds, rounded to 5 ms, negative for early', () => {
    const bias = timingBias(timedRun([-48, -52, -41, -60, -47, -50, -44, -49, 400]), null);
    expect(bias.all).toBe(-50);
    expect(bias.hits).toBe(9);
    expect(timingBias(timedRun([31, 33, 29, 34, 36, 30, 32, 28]), null).all).toBe(30);
  });

  it('leaves missed and wrong presses out, and says nothing under eight hits', () => {
    const seven = timedRun([20, 20, 20, 20, 20, 20, 20]);
    expect(timingBias(seven, null)).toEqual({ hits: 7, all: null, right: null, left: null });
    const eight = [...seven, timed(null, null, 'missed'), timed(null, null, 'wrong'), timed(20)];
    expect(timingBias(eight, null).all).toBe(20);
    expect(timingBias(eight, null).hits).toBe(8);
  });

  it('counts early and late hits and never reports a negative zero', () => {
    const mixed = [-2, -1, -1, 0, -1, -2, 1, 0].map((o, i) =>
      timed(o, null, i % 2 === 0 ? 'early' : 'late'),
    );
    const bias = timingBias(mixed, null);
    expect(bias.hits).toBe(8);
    expect(Object.is(bias.all, 0)).toBe(true);
  });

  it('gives a figure per hand only when both hands have eight hits, and never without a hand split', () => {
    const rightRush = timedRun([-20, -20, -22, -18, -20, -21, -19, -20], RIGHT);
    const leftDrag = timedRun([35, 36, 34, 35, 35, 33, 37, 35], LEFT);
    expect(timingBias([...rightRush, ...leftDrag], sideByPitch)).toMatchObject({
      right: -20,
      left: 35,
      hits: 16,
    });
    expect(timingBias([...rightRush, ...leftDrag.slice(0, 7)], sideByPitch)).toMatchObject({
      all: -20,
      right: null,
      left: null,
    });
    expect(timingBias([...rightRush, ...leftDrag], null)).toMatchObject({
      right: null,
      left: null,
    });
    expect(
      timingBias([...rightRush, ...timedRun(Array<number>(8).fill(0), null)], sideByPitch),
    ).toMatchObject({ right: null, left: null });
  });
});

const TWO_SECOND_BARS = (seconds: number): number | null =>
  seconds < 0 || seconds >= 20 ? null : Math.floor(seconds / 2);
const at = (seconds: number, grade: Judgement['grade'], extra: Partial<Judgement> = {}) => ({
  ...judgement(grade),
  at: seconds,
  ...extra,
});
const verdicts = (...judgements: Judgement[]) =>
  Object.fromEntries(barBadness({ judgements }, TWO_SECOND_BARS));

describe('which bars went badly in a pass', () => {
  it('marks a bar with a missed or wrong note bad and a bar of hits fine', () => {
    expect(
      verdicts(at(0.5, 'perfect'), at(1, 'late'), at(2.5, 'missed'), at(4.5, 'early')),
    ).toEqual({ 0: [], 1: ['missed'], 2: [] });
  });

  it('puts a wrong press in the bar it was pressed in', () => {
    expect(verdicts(at(4.2, 'wrong'), at(4.6, 'perfect'))).toEqual({ 2: ['wrong'] });
    expect(verdicts(at(3.9, 'wrong', { note: null }), at(4.1, 'perfect'))).toEqual({
      1: ['wrong'],
      2: [],
    });
  });

  it('counts a wrong key, a wait of 2 s or more, or a reveal against a bar in Wait for me, and 1.999 s is fine', () => {
    expect(verdicts(at(0, 'perfect', { wrongs: 1 }))).toEqual({ 0: ['wrong'] });
    expect(verdicts(at(2, 'perfect', { waitedMs: 2000 }))).toEqual({ 1: ['slow'] });
    expect(verdicts(at(2, 'perfect', { waitedMs: 1999 }))).toEqual({ 1: [] });
    expect(verdicts(at(4, 'perfect', { revealed: true }))).toEqual({ 2: ['revealed'] });
  });

  it('names each reason once for a bar, and gives a written bar played twice in one pass one verdict', () => {
    expect(
      verdicts(at(2, 'missed'), at(2.5, 'missed'), at(3, 'perfect', { wrongs: 2, waitedMs: 3000 })),
    ).toEqual({ 1: ['missed', 'wrong', 'slow'] });
    const both = barBadness({ judgements: [at(1, 'perfect'), at(11, 'missed')] }, () => 0);
    expect([...both]).toEqual([[0, ['missed']]]);
  });

  it('leaves out judgements outside any bar and bars nothing was judged in', () => {
    expect(verdicts(at(25, 'missed'), at(-1, 'wrong'))).toEqual({});
    expect(verdicts()).toEqual({});
  });
});

describe('how hot a bar is', () => {
  it('starts from nothing: one bad play is 0.3 over one play', () => {
    expect(nextHeat(undefined, true)).toEqual({ heat: 0.3, plays: 1 });
    expect(nextHeat(undefined, false)).toEqual({ heat: 0, plays: 1 });
  });

  it('keeps 0.7 of the old heat and adds 0.3 for a bad play', () => {
    expect(nextHeat({ heat: 0.3, plays: 1 }, true)).toEqual({ heat: 0.51, plays: 2 });
    expect(nextHeat({ heat: 0.3, plays: 1 }, false)).toEqual({ heat: 0.21, plays: 2 });
    expect(nextHeat({ heat: 0.5, plays: 4 }, false)).toEqual({ heat: 0.35, plays: 5 });
  });

  it('never leaves 0 to 1, and stops counting plays at 9999', () => {
    let heat = nextHeat(undefined, true);
    for (let i = 0; i < 200; i++) heat = nextHeat(heat, true);
    expect(heat.heat).toBeLessThanOrEqual(1);
    expect(heat.heat).toBeGreaterThan(0.99);
    expect(nextHeat({ heat: 1, plays: 9999 }, true).plays).toBe(9999);
    expect(nextHeat({ heat: 0, plays: 9999 }, false).heat).toBe(0);
  });

  it('shows nothing before two plays, then 1, 2 or 3 at 0.25, 0.5 and 0.75', () => {
    expect(heatLevel(undefined)).toBe(0);
    expect(heatLevel({ heat: 0.9, plays: 1 })).toBe(0);
    expect(heatLevel({ heat: 0.24, plays: 5 })).toBe(0);
    expect(heatLevel({ heat: 0.25, plays: 2 })).toBe(1);
    expect(heatLevel({ heat: 0.49, plays: 2 })).toBe(1);
    expect(heatLevel({ heat: 0.5, plays: 2 })).toBe(2);
    expect(heatLevel({ heat: 0.74, plays: 2 })).toBe(2);
    expect(heatLevel({ heat: 0.75, plays: 2 })).toBe(3);
    expect(heatLevel({ heat: 1, plays: 9999 })).toBe(3);
  });
});

describe('the worst bars to turn into a hard bit', () => {
  const cells = (...measures: number[]) => measures.map((measure) => ({ measure }));
  const hot = (heat: number, plays = 3) => ({ heat, plays });
  const trouble = (entries: Record<string, { heat: number; plays: number }>) => entries;

  it('is nothing while no bar is shown as hot', () => {
    const bars = cells(0, 1, 2);
    expect(worstRun(bars, {})).toBeNull();
    expect(worstRun(bars, trouble({ 1: hot(0.9, 1) }))).toBeNull();
    expect(worstRun(bars, trouble({ 1: hot(0.2) }))).toBeNull();
  });

  it('is the hottest bar alone when its neighbours are cool', () => {
    expect(worstRun(cells(0, 1, 2, 3), trouble({ 2: hot(0.6), 1: hot(0.1) }))).toEqual({
      from: 2,
      to: 2,
      peak: 0.6,
    });
  });

  it('widens both ways while the neighbour is at least a level-1 bar', () => {
    const heat = trouble({
      1: hot(0.1),
      2: hot(0.3),
      3: hot(0.8),
      4: hot(0.6),
      5: hot(0.26),
      6: hot(0.2),
    });
    expect(worstRun(cells(0, 1, 2, 3, 4, 5, 6, 7), heat)).toEqual({ from: 2, to: 5, peak: 0.8 });
  });

  it('stops at the ends of the piece and at 8 bars, keeping the hottest', () => {
    const bars = cells(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11);
    const heat = trouble(Object.fromEntries(bars.map((b) => [b.measure, hot(0.5)])));
    heat[6] = hot(0.9);
    const run = worstRun(bars, heat);
    expect(run?.peak).toBe(0.9);
    expect((run?.to ?? 0) - (run?.from ?? 0) + 1).toBe(8);
    expect(run?.from).toBeLessThanOrEqual(6);
    expect(run?.to).toBeGreaterThanOrEqual(6);
    expect(worstRun(cells(0, 1), trouble({ 0: hot(0.5), 1: hot(0.5) }))).toEqual({
      from: 0,
      to: 1,
      peak: 0.5,
    });
  });

  it('takes the hotter neighbour first when it cannot take both, and the earlier bar on a tie', () => {
    const bars = cells(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    const heat = trouble({
      0: hot(0.3),
      1: hot(0.3),
      2: hot(0.3),
      3: hot(0.3),
      4: hot(0.9),
      5: hot(0.8),
      6: hot(0.8),
      7: hot(0.8),
      8: hot(0.8),
      9: hot(0.3),
    });
    expect(worstRun(bars, heat)).toEqual({ from: 1, to: 8, peak: 0.9 });
    const tied = trouble({ 3: hot(0.7), 7: hot(0.7) });
    expect(worstRun(bars, tied)?.from).toBe(3);
  });

  it('maps a bar that is played twice to its first occurrence in play order', () => {
    const bars = cells(0, 1, 0, 2);
    expect(worstRun(bars, trouble({ 0: hot(0.6) }))).toEqual({ from: 0, to: 0, peak: 0.6 });
    expect(worstRun(bars, trouble({ 0: hot(0.6), 1: hot(0.4) }))).toEqual({
      from: 0,
      to: 2,
      peak: 0.6,
    });
  });
});
