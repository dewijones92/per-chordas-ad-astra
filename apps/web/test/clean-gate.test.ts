import { describe, expect, it } from 'vitest';
import {
  CleanGate,
  judgePass,
  verdictText,
  type CleanDecision,
  type CleanProbe,
  type CleanSettings,
} from '../src/music/clean-gate.ts';
import type { Judgement, PassRecord } from '../src/music/pass-record.ts';
import type { Loop, Ramp } from '../src/music/transport.ts';

const LOOP: Loop = { start: 0, end: 4 };
const RAMP: Ramp = { step: 0.1, target: 1, mode: 'fixed' };
const SETTINGS: CleanSettings = { accuracy: 0.9, runs: 1, miss: 'hold' };

const judgement = (grade: Judgement['grade']): Judgement => ({
  at: 0,
  note: null,
  pitch: 60,
  grade,
  offsetMs: null,
  wrongs: 0,
  waitedMs: 0,
});

function pass(
  grades: Judgement['grade'][],
  from = 0,
  ended: PassRecord['ended'] = 'wrap',
): PassRecord {
  return { index: 0, from, to: 4, speed: 0.5, ended, judgements: grades.map(judgement) };
}

const probe = (record: PassRecord, targets = 10): CleanProbe => ({
  provisional: () => record,
  targetsBetween: () => targets,
});

const clean = pass(Array<Judgement['grade']>(10).fill('perfect'));
const nineOfTen = pass([...Array<Judgement['grade']>(9).fill('late'), 'missed']);
const eightOfTen = pass([...Array<Judgement['grade']>(8).fill('late'), 'missed', 'wrong']);

describe('the clean-pass gate', () => {
  it('advances to the ramp speed after a clean pass', () => {
    const gate = new CleanGate();
    const decision = gate.plan(0.5, RAMP, LOOP, probe(clean), SETTINGS);
    expect(decision).toMatchObject({
      verdict: 'advance',
      clean: true,
      accuracy: 1,
      from: 0.5,
      to: 0.6,
    });
  });

  it('counts a pass exactly at the threshold as clean and one just under it as not', () => {
    expect(new CleanGate().plan(0.5, RAMP, LOOP, probe(nineOfTen), SETTINGS)?.verdict).toBe(
      'advance',
    );
    const under = new CleanGate().plan(0.5, RAMP, LOOP, probe(eightOfTen), SETTINGS);
    expect(under).toMatchObject({ verdict: 'hold', clean: false, to: 0.5 });
    expect(under?.accuracy).toBeCloseTo(0.8);
  });

  it('holds the speed after a pass that was not clean, or one with nothing judged', () => {
    const gate = new CleanGate();
    expect(gate.plan(0.5, RAMP, LOOP, probe(pass([])), SETTINGS)).toMatchObject({
      verdict: 'hold',
      clean: false,
      to: 0.5,
    });
  });

  it('steps back by the ramp when asked to, but never below the speed it started from', () => {
    const gate = new CleanGate();
    const back: CleanSettings = { ...SETTINGS, miss: 'back' };
    gate.setFloor(0.5);
    expect(gate.plan(0.7, RAMP, LOOP, probe(eightOfTen), back)).toMatchObject({
      verdict: 'back',
      to: 0.6,
    });
    expect(gate.plan(0.6, RAMP, LOOP, probe(eightOfTen), back)).toMatchObject({
      verdict: 'back',
      to: 0.5,
    });
    expect(gate.plan(0.5, RAMP, LOOP, probe(eightOfTen), back)).toMatchObject({
      verdict: 'back',
      to: 0.5,
    });
  });

  it('does not step back when no floor was set', () => {
    const back: CleanSettings = { ...SETTINGS, miss: 'back' };
    expect(new CleanGate().plan(0.7, RAMP, LOOP, probe(eightOfTen), back)?.to).toBe(0.7);
  });

  it('needs the chosen number of clean passes in a row, and a miss starts the count again', () => {
    const gate = new CleanGate();
    const twice: CleanSettings = { ...SETTINGS, runs: 2 };
    expect(gate.plan(0.5, RAMP, LOOP, probe(clean), twice)).toMatchObject({
      verdict: 'hold',
      clean: true,
      run: 1,
      needs: 2,
      to: 0.5,
    });
    expect(gate.plan(0.5, RAMP, LOOP, probe(eightOfTen), twice)).toMatchObject({
      verdict: 'hold',
      clean: false,
      run: 0,
    });
    expect(gate.plan(0.5, RAMP, LOOP, probe(clean), twice)?.run).toBe(1);
    expect(gate.plan(0.5, RAMP, LOOP, probe(clean), twice)).toMatchObject({
      verdict: 'advance',
      run: 2,
      to: 0.6,
    });
    expect(gate.plan(0.6, RAMP, LOOP, probe(clean), twice)).toMatchObject({
      verdict: 'hold',
      run: 1,
    });
  });

  it('never counts a pass that did not start at the loop start, and does not step back for it', () => {
    const gate = new CleanGate();
    const back: CleanSettings = { ...SETTINGS, miss: 'back' };
    gate.setFloor(0.4);
    expect(gate.plan(0.7, RAMP, LOOP, probe(pass(['perfect', 'perfect'], 2)), back)).toMatchObject({
      verdict: 'hold',
      clean: false,
      wholePass: false,
      to: 0.7,
    });
  });

  it('leaves the ramp alone when none of the notes in the loop are yours', () => {
    expect(new CleanGate().plan(0.5, RAMP, LOOP, probe(clean, 0), SETTINGS)).toBeNull();
  });

  it('resets the run when told to, and keeps it through a plain pause', () => {
    const gate = new CleanGate();
    const twice: CleanSettings = { ...SETTINGS, runs: 2 };
    gate.plan(0.5, RAMP, LOOP, probe(clean), twice);
    gate.reset('seek');
    expect(gate.plan(0.5, RAMP, LOOP, probe(clean), twice)?.run).toBe(1);
  });

  it('credits a best speed only to a settled pass that was clean', () => {
    const gate = new CleanGate();
    gate.plan(0.5, RAMP, LOOP, probe(clean), SETTINGS);
    gate.settle(clean, SETTINGS);
    expect(gate.takeSettled()).toEqual({ clean: true, accuracy: 1 });
    expect(gate.takeSettled()).toEqual({ clean: false, accuracy: null });

    gate.plan(0.5, RAMP, LOOP, probe(clean), SETTINGS);
    gate.settle(eightOfTen, SETTINGS);
    expect(gate.takeSettled().clean).toBe(false);
  });

  it('starts the run again when the settled pass turns out worse than the decision saw', () => {
    const gate = new CleanGate();
    const twice: CleanSettings = { ...SETTINGS, runs: 2 };
    gate.plan(0.5, RAMP, LOOP, probe(clean), twice);
    gate.settle(eightOfTen, twice);
    expect(gate.plan(0.5, RAMP, LOOP, probe(clean), twice)?.run).toBe(1);
  });

  it('does not credit a pass settled with no decision, nor one that ended any other way', () => {
    const gate = new CleanGate();
    gate.settle(clean, SETTINGS);
    expect(gate.takeSettled().clean).toBe(false);
    gate.plan(0.5, RAMP, LOOP, probe(clean), SETTINGS);
    gate.settle(pass(['perfect'], 0, 'jump'), SETTINGS);
    gate.settle(clean, SETTINGS);
    expect(gate.takeSettled().clean).toBe(true);
  });

  it('words each verdict for the hint, with the accuracy rounded to a whole percent', () => {
    const base = { wholePass: true, run: 1, needs: 1, from: 0.6 };
    const text = (decision: Partial<CleanDecision>) =>
      verdictText({
        verdict: 'hold',
        clean: false,
        accuracy: 0.824,
        to: 0.6,
        ...base,
        ...decision,
      });
    expect(text({ verdict: 'advance', clean: true, accuracy: 1, to: 0.65 })).toContain('65%');
    expect(text({})).toContain('82%');
    expect(text({ verdict: 'back', to: 0.55 })).toContain('55%');
    expect(text({ clean: true, run: 1, needs: 2 })).toContain('1 of 2');
    expect(text({ verdict: 'advance', clean: true, to: 0.65 })).not.toBe(text({}));
  });
});

describe('judging a pass by itself', () => {
  it('says whether a pass that began at the loop start was clean, with the same threshold as the gate', () => {
    expect(judgePass(LOOP, probe(clean), 0.9)).toEqual({
      clean: true,
      whole: true,
      judged: 10,
      accuracy: 1,
      empty: false,
    });
    expect(judgePass(LOOP, probe(nineOfTen), 0.9)).toMatchObject({ clean: true, judged: 10 });
    expect(judgePass(LOOP, probe(eightOfTen), 0.9)).toMatchObject({ clean: false, whole: true });
    expect(judgePass(LOOP, probe(eightOfTen), 0.9).accuracy).toBeCloseTo(0.8);
  });

  it('never calls a pass clean that began after the loop start, or one with nothing judged', () => {
    expect(judgePass(LOOP, probe(pass(['perfect', 'perfect'], 2)), 0.9)).toMatchObject({
      clean: false,
      whole: false,
    });
    expect(judgePass(LOOP, probe(pass([])), 0.9)).toMatchObject({
      clean: false,
      judged: 0,
      empty: false,
    });
  });

  it('says so when none of the notes in the span are yours, leaving the call to the caller', () => {
    expect(judgePass(LOOP, probe(clean, 0), 0.9).empty).toBe(true);
  });
});
