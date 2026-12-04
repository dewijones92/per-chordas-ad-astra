import { describe, expect, it, vi } from 'vitest';
import { raisesBest, timingBias, type PassRecord } from '../src/music/pass-record.ts';
import { RhythmSession, rhythmTargets } from '../src/music/rhythm-session.ts';
import type { PerfNote } from '../src/music/performance.ts';
const note = (pitch: number, start: number): PerfNote => ({
  pitch,
  start,
  end: start + 0.5,
  bar: 0,
  velocity: 90,
  staff: 0,
  grace: false,
});
it('grades a transposed chord once per pitch and keeps each source note', () => {
  const a = note(60, 1),
    b = note(60, 1.005),
    c = note(64, 1),
    ignored = note(67, 1);
  const targets = rhythmTargets([a, b, c, ignored], (n) => n !== ignored, 12);
  expect(targets.map((t) => t.pitches)).toEqual([[72, 76]]);
  const s = new RhythmSession();
  s.setTargets(targets, 0);
  expect(s.press(72, 1.04, 0.5, 0)).toBe('perfect');
  expect(s.press(76, 1.09, 0.5, 10)).toBe('late');
  expect(s.press(76, 1.09, 0.5, 11)).toBe('wrong');
  expect(s.view().noteHits).toEqual(
    new Map([
      [a, 'perfect'],
      [b, 'perfect'],
      [c, 'late'],
    ]),
  );
  expect(s.view().stats).toEqual({
    notes: 2,
    perfect: 1,
    good: 1,
    wrong: 1,
    missed: 0,
    streak: 0,
    bestStreak: 2,
    accuracy: 2 / 3,
  });
  expect(s.activePops(610).map((p) => p.grade)).toEqual(['late', 'wrong']);
  expect(s.activePops(612)).toEqual([]);
});

it('selects the closest repeated pitch, expires once, and seeks without grading skipped bars', () => {
  const a = note(60, 1),
    b = note(60, 1.14),
    c = note(64, 2),
    d = note(70, 0);
  const s = new RhythmSession();
  s.setTargets(
    rhythmTargets([a, b, c, d], () => true, 0),
    1,
  );
  const listener = vi.fn();
  const unsubscribe = s.subscribe(listener);
  expect(s.advance(1.01, 1, 0)).toBe(false);
  expect(listener).not.toHaveBeenCalled();
  expect(s.press(60, 1.1, 1, 50)).toBe('perfect');
  expect(s.view().noteHits.get(b)).toBe('perfect');
  expect(s.advance(1.19, 1, 100)).toBe(true);
  expect(s.advance(1.2, 1, 101)).toBe(false);
  expect(s.view().noteHits.get(a)).toBe('missed');
  s.finish(1.3, 1, 200);
  expect(s.view().finished).toBe(true);
  expect(s.view().stats.missed).toBe(2);
  s.jumpTo(1.1405);
  expect([...s.view().noteHits.keys()]).toEqual([a]);
  expect(s.press(60, 1.04, 1, 201)).toBe('early');
  unsubscribe();
  const count = listener.mock.calls.length;
  s.reset();
  expect(listener).toHaveBeenCalledTimes(count);
  expect(s.view()).toMatchObject({
    finished: false,
    lastGrade: null,
    stats: { notes: 0, missed: 0, accuracy: 0 },
  });
  expect(s.view().noteHits.size).toBe(0);
  expect(s.activePops(201)).toEqual([]);
});

describe('pass records', () => {
  const loop = { start: 0, end: 3 };
  const first = note(60, 1);
  const second = note(62, 2);
  const third = note(64, 2.9);
  const open = () => {
    const s = new RhythmSession();
    s.setTargets(
      rhythmTargets([first, second, third], () => true, 0),
      0,
    );
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    return { s, passes };
  };

  it('keeps each judgement of the open pass, with its signed timing in real milliseconds', () => {
    const { s } = open();
    expect(s.press(60, 1.04, 0.5, 0)).toBe('perfect');
    expect(s.press(99, 1.5, 0.5, 1)).toBe('wrong');
    const pass = s.provisional(3);
    expect(pass).toMatchObject({ index: 0, from: 0, to: 3, speed: 0.5 });
    expect(pass.judgements).toMatchObject([
      { at: 1, note: first, pitch: 60, grade: 'perfect', wrongs: 0, waitedMs: 0 },
      { at: 1.5, note: null, pitch: 99, grade: 'wrong', offsetMs: null, wrongs: 0, waitedMs: 0 },
    ]);
    expect(pass.judgements[0]?.offsetMs).toBeCloseTo(80, 6);
  });

  it('leaves targets that are still pending out of the provisional pass', () => {
    const { s } = open();
    s.press(60, 1, 1, 0);
    s.advance(2.2, 1, 1);
    expect(s.provisional(3).judgements.map((j) => [j.pitch, j.grade])).toEqual([
      [60, 'perfect'],
      [62, 'missed'],
    ]);
  });

  it('settles a pass when the loop really wraps, marks what was not played as missed, and starts the next one', () => {
    const { s, passes } = open();
    s.press(60, 1, 1, 0);
    s.passEnded(loop, 5);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ index: 0, from: 0, to: 3, ended: 'wrap' });
    expect(passes[0]?.judgements.map((j) => [j.pitch, j.grade])).toEqual([
      [60, 'perfect'],
      [62, 'missed'],
      [64, 'missed'],
    ]);
    expect(s.provisional(3)).toMatchObject({ index: 1, from: 0, judgements: [] });
    s.press(60, 1.15, 1, 6);
    s.passEnded(loop, 7);
    expect(passes[1]?.index).toBe(1);
    expect(passes[1]?.judgements[0]).toMatchObject({ grade: 'late' });
    expect(passes[1]?.judgements[0]?.offsetMs).toBeCloseTo(150, 6);
  });

  it('starts the next pass at the new span start when the span changed at the wrap', () => {
    const { s, passes } = open();
    s.press(60, 1, 1, 0);
    s.passEnded({ start: 0, end: 1.5 }, 5, { start: 1.5, end: 3 });
    expect(passes[0]).toMatchObject({ from: 0, to: 1.5, ended: 'wrap' });
    expect(passes[0]?.judgements.map((j) => [j.pitch, j.grade])).toEqual([[60, 'perfect']]);
    expect(s.provisional(3)).toMatchObject({ index: 1, from: 1.5, judgements: [] });
    expect(s.targetsBetween(1.5, 3)).toBe(2);
  });

  it('settles the open pass when playback finishes or the player jumps away, but not an empty one', () => {
    const { s, passes } = open();
    s.jumpTo(0);
    expect(passes).toEqual([]);
    s.press(60, 1, 1, 0);
    s.jumpTo(1.5);
    expect(passes.map((p) => p.ended)).toEqual(['jump']);
    expect(s.provisional(3).from).toBe(1.5);
    s.finish(3, 1, 10);
    expect(passes.map((p) => p.ended)).toEqual(['jump', 'finish']);
    expect(passes[1]?.judgements.map((j) => j.grade)).toEqual(['missed', 'missed']);
  });

  it('counts the targets inside a span', () => {
    const { s } = open();
    expect(s.targetsBetween(0, 3)).toBe(3);
    expect(s.targetsBetween(1.5, 3)).toBe(2);
    expect(s.targetsBetween(0, 1)).toBe(0);
  });

  it('keeps the timed hits of every pass since the last reset, and none of the misses or wrong keys', () => {
    const { s } = open();
    s.press(60, 1.04, 1, 0);
    s.press(99, 1.5, 1, 1);
    s.passEnded(loop, 5);
    s.press(62, 2.05, 1, 6);
    s.passEnded(loop, 7);
    expect(s.timed().map((j) => [j.pitch, j.grade])).toEqual([
      [60, 'perfect'],
      [62, 'perfect'],
    ]);
    expect(s.timed().map((j) => Math.round(j.offsetMs ?? NaN))).toEqual([40, 50]);
    s.jumpTo(0);
    expect(s.timed()).toHaveLength(2);
    s.reset();
    expect(s.timed()).toEqual([]);
  });
});

describe('any key counts', () => {
  const loop = { start: 0, end: 3 };
  const low = note(60, 1);
  const high = note(64, 1);
  const later = note(67, 1.15);
  const open = (...notes: PerfNote[]) => {
    const s = new RhythmSession();
    s.setTargets(
      rhythmTargets(notes, () => true, 0),
      0,
    );
    s.setAnyPitch(true);
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    return { s, passes };
  };

  it('takes a key that is not in the chord, pressed in time, as a hit', () => {
    const { s } = open(low, high);
    expect(s.press(99, 1.02, 1, 0)).toBe('perfect');
    expect(s.view().noteHits).toEqual(
      new Map([
        [low, 'perfect'],
        [high, 'perfect'],
      ]),
    );
    expect(s.view().stats).toMatchObject({
      notes: 2,
      perfect: 2,
      good: 0,
      wrong: 0,
      missed: 0,
      accuracy: 1,
    });
  });

  it('judges every pitch of a chord with one grade from one tap, each kept with its written note', () => {
    const { s } = open(low, high);
    expect(s.press(99, 1.1, 1, 0)).toBe('late');
    const judgements = s.provisional(3).judgements;
    expect(judgements.map((j) => [j.pitch, j.grade, j.note])).toEqual([
      [60, 'late', low],
      [64, 'late', high],
    ]);
    expect(judgements[0]?.offsetMs).toBeCloseTo(100, 6);
    expect(judgements[1]?.offsetMs).toBeCloseTo(100, 6);
    expect(s.view().stats.notes).toBe(2);
    expect(s.activePops(1).map((p) => [p.pitch, p.grade])).toEqual([
      [60, 'late'],
      [64, 'late'],
    ]);
  });

  it('takes a tap with no target in its window as wrong, and leaves the targets for the next tap', () => {
    const { s } = open(low, high);
    expect(s.press(99, 0.5, 1, 0)).toBe('wrong');
    expect(s.provisional(3).judgements).toMatchObject([
      { pitch: 99, grade: 'wrong', note: null, offsetMs: null },
    ]);
    expect(s.view().stats).toMatchObject({ notes: 0, wrong: 1 });
    expect(s.press(99, 1, 1, 1)).toBe('perfect');
  });

  it('does not let two quick taps both hit one target', () => {
    const { s } = open(low, high);
    expect(s.press(99, 1.02, 1, 0)).toBe('perfect');
    expect(s.press(98, 1.03, 1, 1)).toBe('wrong');
    expect(s.view().stats).toMatchObject({ notes: 2, perfect: 2, wrong: 1 });
  });

  it('gives a tap to the closest target that is still open, so a second tap reaches the other one', () => {
    const { s } = open(low, later);
    expect(s.press(99, 1.1, 1, 0)).toBe('perfect');
    expect(s.view().noteHits.get(later)).toBe('perfect');
    expect(s.view().noteHits.has(low)).toBe(false);
    expect(s.press(99, 1.1, 1, 1)).toBe('late');
    expect(s.view().noteHits.get(low)).toBe('late');
    expect(s.press(99, 1.1, 1, 2)).toBe('wrong');
  });

  it('goes back to matching the pitch when it is switched off', () => {
    const { s } = open(low, high);
    s.setAnyPitch(false);
    expect(s.press(99, 1.02, 1, 0)).toBe('wrong');
    expect(s.press(60, 1.02, 1, 1)).toBe('perfect');
  });

  it('marks a pass played on any key, even when it was switched off part way, and a pass played on the right keys not', () => {
    const { s, passes } = open(low, high);
    s.press(99, 1.02, 1, 0);
    s.setAnyPitch(false);
    s.passEnded(loop, 5);
    s.press(60, 1.02, 1, 6);
    s.passEnded(loop, 7);
    expect(passes.map((p) => p.anyKey)).toEqual([true, false]);
    expect(passes.map((p) => raisesBest(p))).toEqual([false, true]);
  });

  it('marks a pass as any key when the mode was on at its end, even if nobody tapped', () => {
    const { s, passes } = open(low, high);
    s.passEnded(loop, 5);
    expect(passes.map((p) => p.anyKey)).toEqual([true]);
  });

  it('feeds the timing bias as it does a pass on the right keys', () => {
    const notes = Array.from({ length: 8 }, (_, i) => note(60 + i, i + 1));
    const { s } = open(...notes);
    for (let i = 0; i < notes.length; i++) s.press(99, i + 1.05, 1, i);
    const bias = timingBias(s.timed(), null);
    expect(bias.hits).toBe(8);
    expect(bias.all).toBe(50);
  });

  it('counts one tap on a chord once for the timing bias, however many pitches the chord holds', () => {
    const chords = Array.from({ length: 4 }, (_, i) => [note(60, i + 1), note(64, i + 1)]).flat();
    const { s } = open(...chords);
    for (let i = 0; i < 4; i++) s.press(99, i + 1.05, 1, i);
    expect(s.view().stats.notes).toBe(8);
    expect(s.timed()).toHaveLength(4);
    expect(timingBias(s.timed(), null).hits).toBe(4);
  });
});
