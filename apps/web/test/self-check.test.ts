import { describe, expect, it } from 'vitest';
import { CleanGate, verdictText, type CleanSettings } from '../src/music/clean-gate.ts';
import {
  barBadness,
  isClean,
  nextHeat,
  passAccuracy,
  raisesBest,
  type PassRecord,
} from '../src/music/pass-record.ts';
import {
  barIndexAt,
  REACTION_SECONDS,
  SelfCheckSession,
  type SelfCheckScore,
} from '../src/music/self-check.ts';
import type { Loop, Ramp } from '../src/music/transport.ts';

const BARS = [0, 1, 2, 3].map((i) => ({ start: i * 2, end: i * 2 + 2 }));
const SCORE: SelfCheckScore = { bars: BARS, onsets: [0, 1, 2, 3, 4, 5, 6, 7] };
const LOOP: Loop = { start: 0, end: 8 };
const RAMP: Ramp = { step: 0.1, target: 1, mode: 'fixed' };
const SETTINGS: CleanSettings = { accuracy: 0.9, runs: 1, miss: 'hold' };
const barOf = (seconds: number): number | null => barIndexAt(BARS, seconds);

function session(speed = 1): { self: SelfCheckSession; passes: PassRecord[] } {
  const self = new SelfCheckSession(() => speed);
  const passes: PassRecord[] = [];
  self.onPass = (pass) => passes.push(pass);
  self.setScore(SCORE, 0);
  return { self, passes };
}

describe('self-check passes', () => {
  it('records a pass nobody marked as clean, one perfect judgement per bar', () => {
    const { self, passes } = session();
    self.passEnded(LOOP);
    const [pass] = passes;
    expect(pass).toMatchObject({ index: 0, from: 0, to: 8, ended: 'wrap', selfCheck: true });
    expect(pass?.judgements.map((j) => [j.at, j.grade])).toEqual([
      [0, 'perfect'],
      [2, 'perfect'],
      [4, 'perfect'],
      [6, 'perfect'],
    ]);
    expect(pass && passAccuracy(pass)).toBe(1);
    expect(pass && isClean(pass, 0.9)).toBe(true);
    expect(self.view()).toMatchObject({ last: 'clean', lastMarks: 0, passes: 1, marks: 0 });
  });

  it('marks the bar the player was in a reaction time ago, not the bar on screen', () => {
    const { self, passes } = session();
    self.mark(4 + 0.1);
    self.passEnded(LOOP);
    const grades = passes[0]?.judgements.map((j) => j.grade);
    expect(grades).toEqual(['perfect', 'wrong', 'perfect', 'perfect']);
    expect(REACTION_SECONDS).toBeGreaterThan(0.1);
  });

  it('takes the reaction time in real seconds, so a slower pass looks back less far in the music', () => {
    const full = session(1);
    full.self.mark(2.2);
    full.self.passEnded(LOOP);
    expect(full.passes[0]?.judgements.map((j) => j.grade)).toEqual([
      'wrong',
      'perfect',
      'perfect',
      'perfect',
    ]);
    const half = session(0.5);
    half.self.mark(2.2);
    half.self.passEnded(LOOP);
    expect(half.passes[0]?.judgements.map((j) => j.grade)).toEqual([
      'perfect',
      'wrong',
      'perfect',
      'perfect',
    ]);
  });

  it('never marks before the start of the pass, so a tap just after a wrap blames its first bar', () => {
    const { self, passes } = session();
    self.passEnded(LOOP, { start: 2, end: 6 });
    passes.length = 0;
    self.mark(2.05);
    self.passEnded({ start: 2, end: 6 });
    const [pass] = passes;
    expect(pass).toMatchObject({ from: 2, to: 6 });
    expect(pass?.judgements.map((j) => [j.at, j.grade])).toEqual([
      [2, 'wrong'],
      [4, 'perfect'],
    ]);
  });

  it('counts several marks in one bar as one wrong bar and any mark as an unclean pass', () => {
    const { self, passes } = session();
    self.mark(2.9);
    self.mark(3.1);
    self.mark(6.9);
    self.passEnded(LOOP);
    const pass = passes[0];
    expect(pass?.judgements.map((j) => [j.grade, j.wrongs])).toEqual([
      ['perfect', 0],
      ['wrong', 2],
      ['perfect', 0],
      ['wrong', 1],
    ]);
    expect(pass && passAccuracy(pass)).toBe(0);
    expect(pass && isClean(pass, 0.5)).toBe(false);
    expect(self.view()).toMatchObject({ last: 'wrong', lastMarks: 3, marks: 0 });
  });

  it('starts the next pass clean after a marked one', () => {
    const { self, passes } = session();
    self.mark(1);
    self.passEnded(LOOP);
    self.passEnded(LOOP);
    expect(passes.map((p) => p.index)).toEqual([0, 1]);
    expect(passes[1] && isClean(passes[1], 0.9)).toBe(true);
    expect(self.view().last).toBe('clean');
  });

  it('records the part pass when the player seeks after marking something, and says nothing when not', () => {
    const { self, passes } = session();
    self.jumpTo(4);
    expect(passes).toHaveLength(0);
    self.mark(5);
    self.jumpTo(0);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ ended: 'jump', from: 4 });
    expect(passes[0]?.judgements.map((j) => j.at)).toEqual([4]);
    expect(self.view().last).toBeNull();
  });

  it('ends a piece played through with one pass of every bar, once', () => {
    const { self, passes } = session();
    self.finish(8);
    self.finish(8);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ ended: 'finish', to: 8 });
    expect(passes[0]?.judgements).toHaveLength(4);
    expect(self.view().finished).toBe(true);
  });

  it('counts the notes of the loop for the gate, whatever is muted', () => {
    const { self } = session();
    expect(self.targetsBetween(0, 8)).toBe(8);
    expect(self.targetsBetween(2, 4)).toBe(2);
    expect(self.targetsBetween(8, 12)).toBe(0);
  });

  it('forgets everything on reset', () => {
    const { self } = session();
    self.mark(1);
    self.passEnded(LOOP);
    self.reset();
    expect(self.view()).toEqual({
      marks: 0,
      last: null,
      lastMarks: 0,
      passes: 0,
      finished: false,
    });
  });

  it('never raises a best speed as an any-key pass would', () => {
    const { self, passes } = session();
    self.passEnded(LOOP);
    expect(passes[0] && raisesBest(passes[0])).toBe(true);
  });
});

describe('heat from a self-check pass', () => {
  it('counts every bar played as a play, and only the marked bar as bad', () => {
    const { self, passes } = session();
    self.mark(5);
    self.passEnded(LOOP);
    const [pass] = passes;
    if (!pass) throw new Error('no pass');
    const verdicts = barBadness(pass, barOf);
    expect([...verdicts.keys()]).toEqual([0, 1, 2, 3]);
    expect(verdicts.get(2)).toEqual(['wrong']);
    expect(verdicts.get(0)).toEqual([]);
    const bad = (bar: number) => (verdicts.get(bar)?.length ?? 0) > 0;
    expect(nextHeat(undefined, bad(2))).toEqual({ heat: 0.3, plays: 1 });
    expect(nextHeat(undefined, bad(0))).toEqual({ heat: 0, plays: 1 });
  });
});

describe('the clean gate with a self-check probe', () => {
  it('advances after a pass with no marks and holds after a marked one', () => {
    const { self } = session();
    const gate = new CleanGate();
    expect(gate.plan(0.5, RAMP, LOOP, self, SETTINGS)).toMatchObject({
      verdict: 'advance',
      clean: true,
      accuracy: 1,
      to: 0.6,
    });
    self.mark(3);
    expect(gate.plan(0.6, RAMP, LOOP, self, SETTINGS)).toMatchObject({
      verdict: 'hold',
      clean: false,
      accuracy: 0,
      to: 0.6,
    });
  });

  it('goes back a step on a marked pass when asked to, and says it was marked, not scored', () => {
    const { self } = session();
    const gate = new CleanGate();
    gate.setFloor(0.5);
    self.mark(3);
    const decision = gate.plan(0.6, RAMP, LOOP, self, { ...SETTINGS, miss: 'back' });
    expect(decision).toMatchObject({ verdict: 'back', to: 0.5 });
    expect(decision && verdictText(decision, true)).toBe('⏪ Not a clean pass: back to 50%');
    expect(decision && verdictText(decision, false)).toContain('0%');
  });

  it('settles a pass that a late mark spoiled after the gate called it clean', () => {
    const { self, passes } = session();
    const gate = new CleanGate();
    const decision = gate.plan(0.5, RAMP, LOOP, self, { ...SETTINGS, runs: 2 });
    expect(decision).toMatchObject({ clean: true, run: 1 });
    self.mark(7.9);
    self.passEnded(LOOP);
    const settled = passes[0];
    if (!settled) throw new Error('no pass');
    gate.settle(settled, { ...SETTINGS, runs: 2 });
    expect(gate.takeSettled()).toEqual({ clean: false, accuracy: 0 });
    expect(gate.plan(0.5, RAMP, LOOP, self, { ...SETTINGS, runs: 2 })).toMatchObject({ run: 1 });
  });

  it('skips the gate when the loop has no notes', () => {
    const { self } = session();
    expect(new CleanGate().plan(0.5, RAMP, { start: 8, end: 12 }, self, SETTINGS)).toBeNull();
  });
});
