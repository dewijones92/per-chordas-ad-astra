import { describe, expect, it } from 'vitest';
import { isClean, passAccuracy, timingBias, type Judgement } from '../src/music/pass-record.ts';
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
