import type { ColdTry } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { coldTryOf, coldVerdict, passCleanFor } from '../src/music/cold-try.ts';
import { coldChip, coldTip } from '../src/music/hard-bit-best.ts';
import { dayOf } from '../src/music/loop-ribbons.ts';
import type { Judgement } from '../src/music/pass-record.ts';

const local = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute, 0, 0).getTime();

const take = (day: string, over: Partial<ColdTry> = {}): ColdTry => ({
  day,
  at: `${day}T09:30:00.000Z`,
  speed: 0.6,
  hand: 'both',
  ...over,
});

const verdict = (over: Partial<Parameters<typeof coldVerdict>[0]> = {}) =>
  coldVerdict({
    stored: undefined,
    nowMs: local(12, 9, 10),
    anyKey: false,
    varied: false,
    ...over,
  });

describe('which pass is the cold first try', () => {
  it('is the first whole pass of the day on a bit with no cold try yet', () => {
    expect(verdict()).toEqual({ record: true });
  });

  it('is the first whole pass of a new day, even a minute after midnight', () => {
    const stored = take('2026-12-09');
    expect(verdict({ stored, nowMs: local(12, 10, 0, 1) })).toEqual({ record: true });
    expect(verdict({ stored, nowMs: local(12, 9, 23, 59) })).toMatchObject({ record: false });
  });

  it('is judged by the local day, so a pass at 23:59 and one at 00:01 are on different days', () => {
    const late = local(12, 9, 23, 59);
    const early = local(12, 10, 0, 1);
    expect(dayOf(late)).toBe('2026-12-09');
    expect(dayOf(early)).toBe('2026-12-10');
    const stored = take(dayOf(late));
    expect(verdict({ stored, nowMs: late })).toMatchObject({ record: false });
    expect(verdict({ stored, nowMs: early })).toEqual({ record: true });
  });

  it('crosses a month and a year end', () => {
    expect(verdict({ stored: take('2026-11-30'), nowMs: local(12, 1, 8) })).toEqual({
      record: true,
    });
    const newYear = new Date(2027, 0, 1, 8).getTime();
    expect(verdict({ stored: take('2026-12-31'), nowMs: newYear })).toEqual({ record: true });
  });

  it('is not replaced by a second pass on the same day, however good', () => {
    const verdictNow = verdict({ stored: take('2026-12-09', { speed: 0.3 }) });
    expect(verdictNow).toMatchObject({ record: false });
    expect(!verdictNow.record && verdictNow.why).toMatch(/already on record/);
  });

  it('is not recorded when the stored one is from a later day, such as after the clock moved back', () => {
    expect(verdict({ stored: take('2026-12-12') })).toMatchObject({ record: false });
  });

  it('is skipped for a pass tapped on any key, and says why', () => {
    const skipped = verdict({ anyKey: true });
    expect(skipped).toMatchObject({ record: false });
    expect(!skipped.record && skipped.why).toMatch(/any key/);
  });

  it('is skipped for a pass played in a varied rhythm, and says why', () => {
    const skipped = verdict({ varied: true });
    expect(skipped).toMatchObject({ record: false });
    expect(!skipped.record && skipped.why).toMatch(/varied rhythm/);
  });

  it('leaves the day open after a skipped pass, so the next whole pass of that day can still be the cold try', () => {
    const afterSkip = verdict({ stored: undefined, anyKey: false });
    expect(afterSkip).toEqual({ record: true });
  });
});

const judgement = (over: Partial<Judgement> = {}): Judgement => ({
  at: 0,
  note: null,
  pitch: 60,
  grade: 'perfect',
  offsetMs: 0,
  wrongs: 0,
  waitedMs: 0,
  ...over,
});

describe('whether a cold try was clean', () => {
  it('is unknown when no judged mode was on, or nothing was judged', () => {
    expect(passCleanFor({ judgements: [judgement()] }, 'off', 0.9)).toBeUndefined();
    expect(passCleanFor({ judgements: [] }, 'rhythm', 0.9)).toBeUndefined();
    expect(passCleanFor({ judgements: [] }, 'wait', 0.9)).toBeUndefined();
    expect(passCleanFor({ judgements: [] }, 'selfcheck', 0.9)).toBeUndefined();
  });

  it('in Rhythm is clean when enough notes were hit on time, by the clean setting', () => {
    const nine = [
      ...Array.from({ length: 9 }, () => judgement()),
      judgement({ grade: 'missed', offsetMs: null }),
    ];
    expect(passCleanFor({ judgements: nine }, 'rhythm', 0.9)).toBe(true);
    expect(passCleanFor({ judgements: nine }, 'rhythm', 0.95)).toBe(false);
  });

  it('in Wait for me is clean only when no key was wrong and nothing was revealed', () => {
    expect(passCleanFor({ judgements: [judgement(), judgement()] }, 'wait', 0.9)).toBe(true);
    expect(passCleanFor({ judgements: [judgement(), judgement({ wrongs: 1 })] }, 'wait', 0.9)).toBe(
      false,
    );
    expect(
      passCleanFor({ judgements: [judgement({ revealed: true }), judgement()] }, 'wait', 0.9),
    ).toBe(false);
  });

  it('in Self-check is clean only when no mark was pressed', () => {
    const clean = { judgements: [judgement(), judgement()], selfCheck: true };
    const marked = {
      judgements: [judgement(), judgement({ grade: 'wrong' })],
      selfCheck: true,
    };
    expect(passCleanFor(clean, 'selfcheck', 0.5)).toBe(true);
    expect(passCleanFor(marked, 'selfcheck', 0.5)).toBe(false);
  });
});

describe('building a cold try', () => {
  it('holds the local day, the moment, the speed and the hand', () => {
    const at = local(12, 9, 10, 15);
    expect(coldTryOf(at, 0.65, 'right', undefined)).toEqual({
      day: '2026-12-09',
      at: new Date(at).toISOString(),
      speed: 0.65,
      hand: 'right',
    });
  });

  it('carries clean only when a judged mode saw the pass', () => {
    const at = local(12, 9, 10);
    expect(coldTryOf(at, 0.6, 'both', true)).toHaveProperty('clean', true);
    expect(coldTryOf(at, 0.6, 'both', false)).toHaveProperty('clean', false);
    expect(coldTryOf(at, 0.6, 'both', undefined)).not.toHaveProperty('clean');
  });
});

describe('the cold try in the hard-bit chip', () => {
  it('reads as an ice cube and the speed, with a tick or a cross only when a judged mode saw it', () => {
    expect(coldChip(take('2026-12-09', { speed: 0.65 }))).toBe('🧊 cold 65%');
    expect(coldChip(take('2026-12-09', { speed: 0.65, clean: true }))).toBe('🧊 cold 65% ✅');
    expect(coldChip(take('2026-12-09', { speed: 0.65, clean: false }))).toBe('🧊 cold 65% ❌');
  });

  it('names the hand when it was one hand', () => {
    expect(coldChip(take('2026-12-09', { speed: 0.8, hand: 'right' }))).toBe('🧊 cold Right 80%');
    expect(coldChip(take('2026-12-09', { speed: 0.8, hand: 'left' }))).toBe('🧊 cold Left 80%');
  });

  it('has a tooltip that says which day it was taken and how long ago', () => {
    const cold = take('2026-12-09', { at: new Date(local(12, 9, 10)).toISOString(), clean: true });
    const tip = coldTip(cold, local(12, 9, 13));
    expect(tip).not.toContain('2026-12-09');
    expect(tip).toContain(
      new Date(2026, 11, 9).toLocaleDateString([], {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
    );
    expect(tip).toContain('3 h ago');
    expect(tip).toContain('60%');
    expect(tip).toContain('clean');
  });
});
