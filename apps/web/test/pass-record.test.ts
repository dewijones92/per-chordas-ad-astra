import { describe, expect, it } from 'vitest';
import { isClean, passAccuracy, type Judgement } from '../src/music/pass-record.ts';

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
