import { makeMscx, PIANO_WALTZ } from '@pcaa/fixtures';
import { GrowLoop } from '../src/music/grow-loop.ts';
import { parseScoreText } from '../src/music/load.ts';
import { loopSpan } from '../src/music/loop-range.ts';
import { notationSpans, soundingIds } from '../src/music/notation-protocol.ts';
import { ShuffleRun } from '../src/music/shuffle-bag.ts';
import { scoreQuarter } from '../src/music/Notation.tsx';
import { buildPerformance, type Performance } from '../src/music/performance.ts';
import { describe, expect, it, vi } from 'vitest';
import { soundingAt, visibleNotes, maxNoteLength, geometry } from '../src/music/falling.ts';
import { keyboardLayout, keyForPitch } from '../src/music/keyboard.ts';
import {
  capoFor,
  fitRange,
  intervalFor,
  keyName,
  isBlackKey,
  majorKeyName,
  noteName,
  pitchName,
  signedSemitones,
  transposeFifths,
} from '../src/music/keys.ts';
import type { Jump, ScoreMeasure, Volta } from '../src/music/model.ts';
import type { PerfNote } from '../src/music/performance.ts';
import {
  chooseSample,
  gainFor,
  levelGain,
  sampleFile,
  SampleManifest,
} from '../src/music/samples.ts';
import {
  clampSpeed,
  type Loop,
  nextPassSpeed,
  previousPassSpeed,
  rampAtTarget,
  rampNextPercent,
  sameLoopSpan,
  START_LEAD_SECONDS,
  Transport,
} from '../src/music/transport.ts';
import { sectionsOf, unroll } from '../src/music/unroll.ts';

function bars(spec: string, jumps: Record<number, Jump> = {}): ScoreMeasure[] {
  return spec.split(' ').map((token, index) => ({
    index,
    number: index + 1,
    tick: index * 1920,
    ticks: 1920,
    startRepeat: token.startsWith('|:'),
    endRepeat: /:\|(\d)?/.exec(token) ? Number(/:\|(\d)/.exec(token)?.[1] ?? 2) : 0,
    markers: [...token.matchAll(/\[(\w+)\]/g)].map((m) => m[1] ?? ''),
    jump: jumps[index] ?? null,
    sectionEnd: token.endsWith('//'),
    beat: 480,
  }));
}

const played = (measures: ScoreMeasure[], voltas: Volta[] = []) =>
  unroll(measures, voltas)
    .order.map((i) => i + 1)
    .join(' ');

describe('unroll', () => {
  it('plays straight through without repeats', () => {
    expect(played(bars('a b c'))).toBe('1 2 3');
  });

  it('repeats from the start, or from a start repeat, as many times as marked', () => {
    expect(played(bars('a b:|'))).toBe('1 2 1 2');
    expect(played(bars('a |:b c:|3 d'))).toBe('1 2 3 2 3 2 3 4');
  });

  it('takes first and second endings', () => {
    expect(
      played(bars('|:a b c:| d e'), [
        { start: 2, end: 3, endings: [1] },
        { start: 3, end: 4, endings: [2] },
      ]),
    ).toBe('1 2 3 1 2 4 5');
  });

  it('plays D.C. al Fine and D.S. al Coda', () => {
    const dc = bars('a b[fine] c', {
      2: { jumpTo: 'start', playUntil: 'fine', continueAt: '', playRepeats: false },
    });
    expect(played(dc)).toBe('1 2 3 1 2');
    const ds = bars('a b[segno] c[coda] d e[codab]', {
      3: { jumpTo: 'segno', playUntil: 'coda', continueAt: 'codab', playRepeats: false },
    });
    expect(played(ds)).toBe('1 2 3 4 2 3 5');
  });

  it('takes a jump inside a repeat only on the last time through', () => {
    const m = bars('a[segno] |:b c:| d', {
      1: { jumpTo: 'segno', playUntil: 'end', continueAt: '', playRepeats: false },
    });
    expect(played(m)).toBe('1 2 3 2 1 2 3 4');
  });

  it('does not repeat again after a D.C. unless told to', () => {
    const plain = bars('|:a b:| c', {
      2: { jumpTo: 'start', playUntil: 'end', continueAt: '', playRepeats: false },
    });
    expect(played(plain)).toBe('1 2 1 2 3 1 2 3');
    const again = bars('|:a b:| c', {
      2: { jumpTo: 'start', playUntil: 'end', continueAt: '', playRepeats: true },
    });
    expect(played(again)).toBe('1 2 1 2 3 1 2 1 2 3');
  });

  it('treats each section on its own', () => {
    const m = bars('a b:|// c d:|');
    expect(sectionsOf(m)).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(played(m)).toBe('1 2 1 2 3 4 3 4');
  });

  it('warns about a jump to a missing label and carries on', () => {
    const m = bars('a b', {
      1: { jumpTo: 'nowhere', playUntil: 'end', continueAt: '', playRepeats: false },
    });
    const result = unroll(m, []);
    expect(result.order).toEqual([0, 1]);
    expect(result.warnings[0]).toMatch(/no "nowhere"/);
  });

  it('stops a score whose repeats never end', () => {
    const m = bars('a:|9').map((bar) => ({ ...bar, endRepeat: 100_000 }));
    const result = unroll(m, []);
    expect(result.order.length).toBeLessThanOrEqual(20_002);
    expect(result.warnings[0]).toMatch(/never end/);
  });
});

const note = (pitch: number, start: number, end: number, staff = 0): PerfNote => ({
  pitch,
  start,
  end,
  staff,
  velocity: 80,
  bar: 0,
  grace: false,
});

describe('Transport', () => {
  const notes = [note(60, 0, 1), note(62, 1, 2), note(64, 2, 3), note(65, 3, 4)];

  it('schedules notes in the look-ahead window at the right audio time', () => {
    const t = new Transport(notes, 4);
    t.play(10);
    const start = 10 + START_LEAD_SECONDS;
    expect(t.pump(10, 0.1, () => true).map((s) => [s.note.pitch, s.when])).toEqual([[60, start]]);
    expect(t.pump(10.1, 1.0, () => true).map((s) => s.note.pitch)).toEqual([62]);
    expect(t.songAt(start + 1.5)).toBeCloseTo(1.5);
  });

  it('sounds a pedalled note until the pedal lifts, but never past the end of a loop', () => {
    const pedalled = [{ ...note(60, 0, 1), soundEnd: 3 }, note(62, 1, 2)];
    const straight = new Transport(pedalled, 4);
    straight.play(0);
    expect(straight.pump(0, 5, () => true).map((s) => s.duration)).toEqual([3, 1]);
    const looped = new Transport(pedalled, 4);
    looped.setLoop({ start: 0, end: 2 }, 0);
    looped.play(0);
    expect(looped.pump(0, 1, () => true).map((s) => s.duration)).toEqual([2]);
  });

  it('starts a rolled note late, and leaves it out when a loop ends before it', () => {
    const rolled = [{ ...note(64, 1.9, 3), soundStart: 2.02 }];
    const start = START_LEAD_SECONDS;
    const straight = new Transport(rolled, 4);
    straight.play(0);
    const [struck] = straight.pump(0, 3, () => true);
    expect(struck?.when).toBeCloseTo(start + 2.02, 9);
    expect(struck?.duration).toBeCloseTo(0.98, 9);
    const looped = new Transport(rolled, 4);
    looped.setLoop({ start: 0, end: 2 }, 0);
    looped.play(0);
    expect(looped.pump(0, 1.98, () => true)).toEqual([]);
  });

  it('halves the pace at half speed and keeps the place when the speed changes', () => {
    const t = new Transport(notes, 4);
    t.setSpeed(0.5, 0);
    t.play(0);
    const s = t.pump(0, 3, () => true);
    expect(s.map((x) => [x.note.pitch, x.when - START_LEAD_SECONDS, x.duration])).toEqual([
      [60, 0, 2],
      [62, 2, 2],
    ]);
    const before = t.songAt(2 + START_LEAD_SECONDS);
    t.setSpeed(1, 2 + START_LEAD_SECONDS);
    expect(t.songAt(2 + START_LEAD_SECONDS)).toBeCloseTo(before);
    expect(clampSpeed(9)).toBe(2);
    expect(clampSpeed(0)).toBe(0.05);
  });

  it('wraps a loop seamlessly and keeps going', () => {
    const t = new Transport(notes, 4);
    t.setLoop({ start: 1, end: 3 }, 0);
    t.play(0);
    const lead = START_LEAD_SECONDS;
    const s = t.pump(0, 4.5, () => true);
    expect(s.map((x) => [x.note.pitch, Number((x.when - lead).toFixed(3))])).toEqual([
      [62, 0],
      [64, 1],
      [62, 2],
      [64, 3],
      [62, 4],
    ]);
    expect(t.songAt(lead + 2.5)).toBeCloseTo(1.5);
    expect(t.finished(lead + 100)).toBe(false);
  });

  it('waits for a count-in each time the loop goes round, holding at the loop start meanwhile', () => {
    const t = new Transport(notes, 4);
    const wraps: [number, number][] = [];
    t.loopLead = (song, speed) => (song === 1 ? 0.5 / speed : 0);
    t.onWrap = (at, lead) => wraps.push([Number(at.toFixed(3)), lead]);
    t.setLoop({ start: 1, end: 3 }, 0);
    t.play(0);
    const lead = START_LEAD_SECONDS;
    const s = t.pump(0, 5.6, () => true);
    expect(s.map((x) => [x.note.pitch, Number((x.when - lead).toFixed(3))])).toEqual([
      [62, 0],
      [64, 1],
      [62, 2.5],
      [64, 3.5],
      [62, 5],
    ]);
    expect(wraps).toEqual([
      [Number((2 + lead).toFixed(3)), 0.5],
      [Number((4.5 + lead).toFixed(3)), 0.5],
    ]);
    expect(t.songAt(lead + 2.25)).toBeCloseTo(1);
    expect(t.speedAt(lead + 2.25)).toBe(1);
    expect(t.songAt(lead + 3)).toBeCloseTo(1.5);
  });

  it('starts at the loop when playing from outside it, and seeks while paused', () => {
    const t = new Transport(notes, 4);
    t.seek(3.5, 0);
    expect(t.songAt(0)).toBe(3.5);
    t.setLoop({ start: 1, end: 2 }, 0);
    expect(t.songAt(0)).toBe(1);
    t.play(0);
    expect(t.pump(0, 0.5, () => true).map((x) => x.note.pitch)).toEqual([62]);
  });

  it('skips notes the filter leaves out, finishes at the end, and restarts from the top', () => {
    const t = new Transport(notes, 4);
    t.play(0);
    const s = t.pump(0, 5, (n) => n.pitch !== 62);
    expect(s.map((x) => x.note.pitch)).toEqual([60, 64, 65]);
    expect(t.finished(5)).toBe(true);
    t.pause(5);
    expect(t.songAt(5)).toBe(4);
    t.play(6);
    expect(t.songAt(6 + START_LEAD_SECONDS)).toBe(0);
  });

  it('speeds up each loop at the wrap without dropping the first note of a pass', () => {
    const t = new Transport(notes, 4);
    t.setSpeed(0.5, 0);
    t.setLoop({ start: 0, end: 2 }, 0);
    t.ramp = { step: 0.5, target: 1, mode: 'relative' };
    t.play(0);
    const lead = START_LEAD_SECONDS;
    const s = t.pump(0, 9, () => true);
    expect(
      s.map((x) => [
        x.note.pitch,
        Number((x.when - lead).toFixed(3)),
        Number(x.duration.toFixed(3)),
      ]),
    ).toEqual([
      [60, 0, 2],
      [62, 2, 2],
      [60, 4, 1.333],
      [62, 5.333, 1.333],
      [60, 6.667, 1],
      [62, 7.667, 1],
      [60, 8.667, 1],
    ]);
    expect(t.speedAt(lead + 1)).toBe(0.5);
    expect(t.speedAt(lead + 5)).toBe(0.75);
    expect(t.speedAt(lead + 8)).toBe(1);
    expect(t.songAt(lead + 3.999)).toBeCloseTo(2, 2);
    expect(t.songAt(lead + 4.001)).toBeCloseTo(0, 2);
  });

  it('speeds up by a share of the last pass, stops at the chosen target, and plays as slow as 5%', () => {
    const t = new Transport(notes, 4);
    t.setSpeed(0.01, 0);
    expect(t.speed).toBe(0.05);
    t.setSpeed(0.5, 0);
    t.setLoop({ start: 0, end: 1 }, 0);
    t.ramp = { step: 0.2, target: 1, mode: 'relative' };
    t.play(0);
    t.pump(0, 30, () => true);
    const lead = START_LEAD_SECONDS;
    expect(t.speedAt(lead + 1)).toBe(0.5);
    expect(t.speedAt(lead + 2.5)).toBe(0.6);
    expect(t.speedAt(lead + 4)).toBe(0.72);
    expect(t.speedAt(lead + 5.5)).toBe(0.864);
    expect(t.speedAt(lead + 6.8)).toBe(1);
    expect(t.speedAt(lead + 25)).toBe(1);
  });

  it('makes each pass exactly the chosen percent faster than the last, at any speed', () => {
    expect(nextPassSpeed(0.5, { step: 0.01, target: 1, mode: 'relative' })).toBe(0.505);
    expect(nextPassSpeed(0.15, { step: 0.01, target: 1, mode: 'relative' })).toBe(0.1515);
    expect(nextPassSpeed(0.5, { step: 0.025, target: 1, mode: 'relative' })).toBe(0.5125);
    expect(nextPassSpeed(0.05, { step: 0.005, target: 1, mode: 'relative' })).toBe(0.05025);
    expect(nextPassSpeed(0.5, { step: 0.05, target: 0.4, mode: 'relative' })).toBe(0.5);
    expect(nextPassSpeed(0.99, { step: 0.05, target: 1, mode: 'relative' })).toBe(1);
    expect(nextPassSpeed(1.2, { step: 0.05, target: 1, mode: 'relative' })).toBe(1.2);
  });

  it('steps a pass speed back down by the ramp, never below the floor or above where it is', () => {
    const relative = { step: 0.2, target: 1, mode: 'relative' as const };
    const fixed = { step: 0.1, target: 1, mode: 'fixed' as const };
    expect(previousPassSpeed(nextPassSpeed(0.5, relative), relative, 0.05)).toBe(0.5);
    expect(previousPassSpeed(0.7, fixed, 0.5)).toBe(0.6);
    expect(previousPassSpeed(0.55, fixed, 0.5)).toBe(0.5);
    expect(previousPassSpeed(0.4, fixed, 0.5)).toBe(0.4);
  });

  it('compares loops by their span', () => {
    expect(sameLoopSpan(null, null)).toBe(true);
    expect(sameLoopSpan(null, { start: 0, end: 2 })).toBe(false);
    expect(sameLoopSpan({ start: 0, end: 2 }, { start: 0, end: 2 + 1e-12 })).toBe(true);
    expect(sameLoopSpan({ start: 0, end: 2 }, { start: 1, end: 2 })).toBe(false);
  });

  it('adds the same number of points each pass in fixed mode, stops at the target and never slows down', () => {
    const fixed = (step: number, target: number) => ({ step, target, mode: 'fixed' as const });
    expect(nextPassSpeed(0.6, fixed(0.01, 1))).toBe(0.61);
    expect(nextPassSpeed(0.61, fixed(0.01, 1))).toBe(0.62);
    expect(nextPassSpeed(0.15, fixed(0.01, 1))).toBe(0.16);
    expect(nextPassSpeed(0.05, fixed(0.005, 1))).toBe(0.055);
    expect(nextPassSpeed(0.6, fixed(0.05, 1))).toBe(0.65);
    expect(nextPassSpeed(0.1 + 0.2, fixed(0.01, 1))).toBe(0.31);
    expect(nextPassSpeed(0.995, fixed(0.01, 1))).toBe(1);
    expect(nextPassSpeed(0.5, fixed(0.05, 0.4))).toBe(0.5);
    expect(nextPassSpeed(1.2, fixed(0.05, 1))).toBe(1.2);
  });

  it('speeds up by fixed points each loop pass in fixed mode', () => {
    const t = new Transport(notes, 4);
    t.setSpeed(0.5, 0);
    t.setLoop({ start: 0, end: 1 }, 0);
    t.ramp = { step: 0.1, target: 0.7, mode: 'fixed' };
    t.play(0);
    t.pump(0, 30, () => true);
    const lead = START_LEAD_SECONDS;
    expect(t.speedAt(lead + 1)).toBe(0.5);
    expect(t.speedAt(lead + 2.5)).toBe(0.6);
    expect(t.speedAt(lead + 4)).toBe(0.7);
    expect(t.speedAt(lead + 25)).toBe(0.7);
  });

  it('keeps the music waiting for a count-in when you seek, change speed or loop during it', () => {
    const t = new Transport(notes, 4);
    t.play(10);
    const start = 10 + START_LEAD_SECONDS;
    t.seek(2, 1);
    expect(t.songAt(5)).toBe(2);
    expect(t.pump(1, 12, () => true).map((x) => [x.note.pitch, x.when])).toEqual([
      [64, start],
      [65, start + 1],
    ]);
    t.setSpeed(0.5, 2);
    expect(t.songAt(5)).toBe(2);
    expect(t.songAt(start + 1)).toBeCloseTo(2.5);
    t.setLoop({ start: 1, end: 3 }, 3);
    expect(t.songAt(5)).toBe(2);
    expect(t.songAt(start + 1)).toBeCloseTo(2.5);
  });

  it('reports the coming pass speed during a loop count-in, and a speed change then keeps the count-in', () => {
    const t = new Transport(notes, 4);
    t.setSpeed(0.5, 0);
    t.loopLead = () => 1;
    t.ramp = { step: 0.02, target: 1, mode: 'relative' };
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    const lead = START_LEAD_SECONDS;
    t.pump(0, 4.5, () => true);
    const inCountIn = lead + 4.5;
    expect(t.songAt(inCountIn)).toBe(0);
    expect(t.speedAt(inCountIn)).toBe(0.51);
    expect(t.setSpeed(0.51, inCountIn)).toBe(false);
    expect(t.setSpeed(0.6, inCountIn)).toBe(true);
    expect(t.songAt(lead + 4.9)).toBe(0);
    expect(t.songAt(lead + 6)).toBeCloseTo(0.6);
    t.pump(inCountIn, 1, () => true);
    t.seek(1, lead + 4.6);
    expect(t.songAt(lead + 4.9)).toBe(1);
    expect(t.songAt(lead + 6)).toBeCloseTo(1.6);
  });

  it('is not running during a loop count-in, just as during the first one', () => {
    const t = new Transport(notes, 4);
    t.loopLead = () => 1;
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    const lead = START_LEAD_SECONDS;
    expect(t.running(lead / 2)).toBe(false);
    expect(t.running(lead + 1)).toBe(true);
    t.pump(0, 2.5, () => true);
    expect(t.running(lead + 2.5)).toBe(false);
    expect(t.running(lead + 3.01)).toBe(true);
  });

  it('counts a loop pass only when it ran whole, at the speed it was played', () => {
    const lead = START_LEAD_SECONDS;
    const t = new Transport(notes, 4);
    t.setLoop({ start: 0, end: 2 }, 0);
    t.setSpeed(0.5, 0);
    t.play(0);
    t.pump(0, 5, () => true);
    expect(t.takePasses(lead + 3)).toEqual([]);
    expect(t.takePasses(lead + 4.01)).toEqual([{ speed: 0.5, loop: { start: 0, end: 2 } }]);

    const u = new Transport(notes, 4);
    u.setLoop({ start: 0, end: 2 }, 0);
    u.seek(1.5, 0);
    u.setSpeed(1, 0);
    u.play(0);
    u.pump(0, 4, () => true);
    expect(u.takePasses(lead + 1)).toEqual([]);
    expect(u.takePasses(lead + 2.6)).toEqual([{ speed: 1, loop: { start: 0, end: 2 } }]);
    u.seek(1, lead + 3);
    u.pump(lead + 3, 3, () => true);
    expect(u.takePasses(2 * lead + 4.1)).toEqual([]);
    u.pump(2 * lead + 5, 3, () => true);
    expect(u.takePasses(2 * lead + 6.1)).toEqual([{ speed: 1, loop: { start: 0, end: 2 } }]);
    u.pause(2 * lead + 6.2);
    expect(u.takePasses(100)).toEqual([]);
  });

  it('keeps only the latest pending passes when nobody collects them', () => {
    const t = new Transport(notes, 4);
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    for (let i = 0; i < 60; i += 1) t.pump(i * 2, 3, () => true);
    const kept = t.takePasses(1000);
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThanOrEqual(16);
  });

  it('lets a wrap plan choose the next pass speed and loop, with no restart', () => {
    const lead = START_LEAD_SECONDS;
    const t = new Transport(notes, 4);
    const plan = vi.fn((_ctx: number, speed: number, loop: Loop) =>
      loop.start === 0 ? { speed: 0.5, loop: { start: 1, end: 3 } } : { speed, loop },
    );
    t.wrapPlan = plan;
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    const s = t.pump(0, 2.5, () => true);
    expect(plan).toHaveBeenCalledTimes(1);
    expect(plan.mock.calls[0]?.[0]).toBeCloseTo(lead + 2);
    expect(plan.mock.calls[0]?.slice(1)).toEqual([1, { start: 0, end: 2 }]);
    expect(t.speed).toBe(0.5);
    expect(t.loop).toEqual({ start: 1, end: 3 });
    expect(s.map((x) => [x.note.pitch, Number((x.when - lead).toFixed(3))])).toEqual([
      [60, 0],
      [62, 1],
      [62, 2],
    ]);
    expect(t.speedAt(lead + 1)).toBe(1);
    expect(t.speedAt(lead + 3)).toBe(0.5);
    expect(t.songAt(lead + 3)).toBeCloseTo(1.5);
  });

  it('widens the loop at the wrap from a grow step, keeping the speed and the place, with no restart', () => {
    const lead = START_LEAD_SECONDS;
    const waltz = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50')));
    const goal = { from: 0, to: 1 };
    const grow = new GrowLoop();
    const first = loopSpan(waltz, grow.begin(goal, 'bar', 'forward', waltz));
    expect(first).toEqual({ start: 0, end: 1.5 });
    if (!first) return;
    const t = new Transport(waltz.notes, waltz.duration);
    t.setSpeed(0.5, 0);
    t.wrapPlan = (_ctx, speed, loop) => {
      const wrap = grow.advance(true, goal, 'bar', 'forward', waltz);
      return { speed, loop: loopSpan(waltz, wrap.to) ?? loop };
    };
    t.setLoop(first, 0);
    t.play(0);
    const scheduled = t.pump(0, 3.2, () => true);
    expect(t.loop).toEqual({ start: 0, end: 3 });
    expect(t.speed).toBe(0.5);
    expect(grow.span).toEqual(goal);
    expect(t.speedAt(lead + 1)).toBe(0.5);
    expect(t.songAt(lead + 2.9)).toBeCloseTo(1.45, 1);
    expect(t.songAt(lead + 3.1)).toBeCloseTo(0.05, 1);
    expect(t.songAt(lead + 4)).toBeCloseTo(0.5, 1);
    expect(t.takeWraps(lead + 3.01)).toEqual([{ start: 0, end: 1.5 }]);
    expect(scheduled.filter((s) => s.note.start < 1.5 - 1e-9).length).toBeGreaterThan(0);
    t.pump(3.2, 6, () => true);
    expect(t.takeWrapped(lead + 9.1)).toEqual([
      { ended: { start: 0, end: 3 }, next: { start: 0, end: 3 } },
    ]);
  });

  it('moves on to the next shuffled hard bit after its passes at the wrap, holding the speed and the pace, with no restart', () => {
    const lead = START_LEAD_SECONDS;
    const first: Loop = { start: 0, end: 1 };
    const second: Loop = { start: 2, end: 3 };
    const loops = new Map<string, Loop>([
      ['a', first],
      ['b', second],
    ]);
    const run = new ShuffleRun(['a', 'b'], 2, () => 0.99);
    expect(run.step).toEqual({ bit: 'a', pass: 1, left: 1 });
    const t = new Transport(notes, 4);
    t.setSpeed(0.5, 0);
    t.wrapPlan = (_ctx, speed, loop) => ({
      speed,
      loop: loops.get(run.advance().bit) ?? loop,
    });
    t.setLoop(first, 0);
    t.play(0);
    const scheduled = t.pump(0, 6.5, () => true);
    expect(run.step).toEqual({ bit: 'b', pass: 2, left: 0 });
    expect(t.loop).toEqual(second);
    expect(t.speed).toBe(0.5);
    expect(scheduled.map((s) => [s.note.pitch, Number((s.when - lead).toFixed(3))])).toEqual([
      [60, 0],
      [60, 2],
      [64, 4],
      [64, 6],
    ]);
    expect(t.speedAt(lead + 5)).toBe(0.5);
    expect(t.songAt(lead + 3)).toBeCloseTo(0.5);
    expect(t.songAt(lead + 5)).toBeCloseTo(2.5);
    expect(t.takeWrapped(lead + 6.1)).toEqual([
      { ended: first, next: first },
      { ended: first, next: second },
      { ended: second, next: second },
    ]);
  });

  it('reports each wrap with the loop that ended, and the pass that ran whole under the old loop', () => {
    const lead = START_LEAD_SECONDS;
    const t = new Transport(notes, 4);
    t.wrapPlan = (_ctx, speed, loop) =>
      loop.start === 0 ? { speed: 0.5, loop: { start: 1, end: 3 } } : { speed, loop };
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    t.pump(0, 2.5, () => true);
    expect(t.takeWraps(lead + 1.9)).toEqual([]);
    expect(t.takeWraps(lead + 2.01)).toEqual([{ start: 0, end: 2 }]);
    expect(t.takeWraps(lead + 100)).toEqual([]);
    expect(t.takePasses(lead + 2.01)).toEqual([{ speed: 1, loop: { start: 0, end: 2 } }]);
    t.pump(lead + 2.5, 4, () => true);
    expect(t.takeWraps(lead + 6.01)).toEqual([{ start: 1, end: 3 }]);
    expect(t.takePasses(lead + 6.01)).toEqual([{ speed: 0.5, loop: { start: 1, end: 3 } }]);
  });

  it('drops pending wraps and passes when it is paused or restarted', () => {
    const lead = START_LEAD_SECONDS;
    const t = new Transport(notes, 4);
    t.setLoop({ start: 0, end: 2 }, 0);
    t.play(0);
    t.pump(0, 2.5, () => true);
    t.pause(lead + 1);
    expect(t.takeWraps(100)).toEqual([]);
    expect(t.takePasses(100)).toEqual([]);
  });

  it('treats setting an equal loop as no change, and leaves the pass running', () => {
    const lead = START_LEAD_SECONDS;
    const t = new Transport(notes, 4);
    expect(t.setLoop({ start: 0, end: 2 }, 0)).toBe(true);
    expect(t.setLoop({ start: 0, end: 2 }, 0)).toBe(false);
    expect(t.setLoop({ start: 0, end: 2 + 1e-12 }, 0)).toBe(false);
    expect(t.setLoop({ start: 0, end: 3 }, 0)).toBe(true);
    expect(t.setLoop(null, 0)).toBe(true);
    expect(t.setLoop(null, 0)).toBe(false);

    const u = new Transport(notes, 4);
    u.setLoop({ start: 0, end: 2 }, 0);
    u.play(0);
    u.pump(0, 1, () => true);
    expect(u.setLoop({ start: 0, end: 2 }, lead + 1)).toBe(false);
    u.pump(1, 2, () => true);
    expect(u.takePasses(lead + 2.01)).toEqual([{ speed: 1, loop: { start: 0, end: 2 } }]);
  });

  it('treats setting the same speed as no change', () => {
    const t = new Transport(notes, 4);
    t.play(0);
    expect(t.setSpeed(1, 0)).toBe(false);
    expect(t.setSpeed(0.5, 0)).toBe(true);
  });

  it('does nothing when not playing', () => {
    const t = new Transport(notes, 4);
    expect(t.pump(0, 1, () => true)).toEqual([]);
    t.pause(0);
    expect(t.playing).toBe(false);
  });
});

describe('keys and names', () => {
  it('names notes and keys, and transposes key signatures', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(61)).toBe('C♯4');
    expect(noteName(61, true)).toBe('D♭4');
    expect(pitchName(70)).toBe('A♯');
    expect(pitchName(70, true)).toBe('B♭');
    expect(pitchName(-2)).toBe('A♯');
    expect(majorKeyName(0)).toBe('C');
    expect(majorKeyName(-3)).toBe('E♭');
    expect(majorKeyName(1)).toBe('G');
    expect(transposeFifths(1, 2)).toBe(3);
    expect(majorKeyName(transposeFifths(-3, -1))).toBe('D');
    expect(transposeFifths(0, 1)).toBe(-5);
    expect(signedSemitones(0)).toBe('written key');
    expect(signedSemitones(-1)).toBe('−1 semitone');
    expect(signedSemitones(3)).toBe('+3 semitones');
    expect(isBlackKey(61)).toBe(true);
    expect(isBlackKey(60)).toBe(false);
  });

  it('names the interval that lands on the key we show', () => {
    expect(intervalFor(1, -1)).toBe('-m2');
    expect(intervalFor(1, 2)).toBe('M2');
    expect(intervalFor(0, 6)).toBe('A4');
    expect(intervalFor(0, -6)).toBe('-d5');
    expect(intervalFor(0, 12)).toBe('P8');
    expect(intervalFor(-3, 13)).toBe('A8');
    expect(intervalFor(0, 0)).toBe('');
  });

  it('suggests a capo only when transposing up, and only up to fret 9', () => {
    expect(capoFor(2)).toBe(2);
    expect(capoFor(9)).toBe(9);
    expect(capoFor(0)).toBeNull();
    expect(capoFor(-3)).toBeNull();
    expect(capoFor(10)).toBeNull();
    expect(keyName(-3, false)).toBe('E♭ major');
    expect(keyName(0, true)).toBe('A minor');
    expect(keyName(transposeFifths(0, 2), true)).toBe('B minor');
  });

  it('fits the keyboard to the music in whole octaves, at least three', () => {
    expect(fitRange(62, 67, false)).toEqual({ low: 48, high: 83 });
    expect(fitRange(40, 81, false)).toEqual({ low: 36, high: 83 });
    expect(fitRange(40, 81, true)).toEqual({ low: 21, high: 108 });
  });
});

describe('keyboard layout', () => {
  it('spaces white keys evenly and sits black keys on the boundaries', () => {
    const layout = keyboardLayout({ low: 60, high: 71 }, 700);
    expect(layout.whiteWidth).toBe(100);
    expect(layout.byPitch.get(60)).toMatchObject({ x: 0, width: 100, black: false });
    expect(layout.byPitch.get(62)?.x).toBe(100);
    expect(layout.byPitch.get(61)?.black).toBe(true);
    expect(layout.byPitch.get(61)?.x).toBeCloseTo(100 - 31);
    expect(keyForPitch(layout, 20, { low: 60, high: 71 })?.pitch).toBe(60);
    expect(keyForPitch(layout, 99, { low: 60, high: 71 })?.pitch).toBe(71);
  });
});

describe('piano samples', () => {
  const manifest = SampleManifest.parse({
    name: 'x',
    author: 'y',
    licence: 'z',
    pitches: [21, 24, 27, 60, 63],
    layers: [
      { name: 'p', velocity: 40 },
      { name: 'mf', velocity: 80 },
      { name: 'f', velocity: 115 },
    ],
    file: '{pitch}-{layer}.ogg',
  });

  it('picks the nearest sample, the nearest loudness, and the playback rate', () => {
    expect(chooseSample(manifest, 61, 80)).toEqual({ pitch: 60, layer: 'mf', rate: 2 ** (1 / 12) });
    expect(chooseSample(manifest, 62, 30).layer).toBe('p');
    expect(chooseSample(manifest, 62, 127).pitch).toBe(63);
    expect(sampleFile(manifest, 60, 'f')).toBe('60-f.ogg');
  });

  it('makes louder notes louder without silencing quiet ones', () => {
    expect(gainFor(1)).toBeGreaterThan(0.04);
    expect(gainFor(80)).toBe(1);
    expect(gainFor(40)).toBeCloseTo(0.5 ** 1.7, 6);
    expect(gainFor(127)).toBeLessThan(1.8);
    const levels = [1, 20, 40, 60, 80, 100, 127].map(gainFor);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('changes layer where the piano it was measured on does, louder keys eased first', () => {
    const layerAt = (velocity: number) => chooseSample(manifest, 60, velocity).layer;
    expect([1, 55.9, 56, 95, 106, 107, 127].map(layerAt)).toEqual([
      'p',
      'p',
      'mf',
      'mf',
      'mf',
      'f',
      'f',
    ]);
  });

  it('takes the lower recording when a key sits exactly between two', () => {
    const wide = { ...manifest, pitches: [60, 62] };
    expect(chooseSample(wide, 61, 80).pitch).toBe(60);
  });

  it('brings each key of each layer to the level written for it, and leaves the rest alone', () => {
    const levels = { '60': { p: 6, mf: 0, f: -20 } };
    expect(levelGain(levels, 60, 'p')).toBeCloseTo(1.995, 3);
    expect(levelGain(levels, 60, 'mf')).toBe(1);
    expect(levelGain(levels, 60, 'f')).toBeCloseTo(0.1, 9);
    expect(levelGain(levels, 61, 'p')).toBe(1);
    expect(levelGain(null, 60, 'p')).toBe(1);
  });
});

describe('falling notes geometry', () => {
  const notes = [note(60, 0, 4), note(62, 1, 1.5), note(64, 2, 2.5), note(65, 6, 7)];

  it('finds the notes on screen, including long notes that started earlier', () => {
    const longest = maxNoteLength(notes);
    expect(longest).toBe(4);
    expect(visibleNotes(notes, 3, 6, longest).map((n) => n.pitch)).toEqual([60, 65]);
    expect(soundingAt(notes, 1.2, longest).map((n) => n.pitch)).toEqual([60, 62]);
  });

  it('keeps the keyboard a sensible share of the height', () => {
    const g = geometry({ width: 800, height: 600, range: { low: 48, high: 83 }, lookAhead: 3 });
    expect(g.keyboardHeight).toBe(120);
    expect(g.notesHeight).toBe(480);
    expect(g.pxPerSecond).toBe(160);
  });
});

describe('notation follow-along', () => {
  it('turns a timemap into note spans and bar starts', () => {
    const spans = notationSpans(
      [
        { qstamp: 0, measureOn: 'm1', on: ['a', 'b'] },
        { qstamp: 1, off: ['a'], on: ['c'] },
        { qstamp: 2, off: ['b', 'c'] },
        { qstamp: 3, measureOn: 'm2', on: ['d'] },
      ],
      (id) => ({ a: 60, b: 64, c: 67, d: 72 })[id] ?? -1,
    );
    expect(spans.measures).toEqual([
      { id: 'm1', q: 0 },
      { id: 'm2', q: 3 },
    ]);
    expect(spans.notes).toEqual([
      { id: 'a', on: 0, off: 1, pitch: 60 },
      { id: 'b', on: 0, off: 2, pitch: 64 },
      { id: 'c', on: 1, off: 2, pitch: 67 },
      { id: 'd', on: 3, off: 3.25, pitch: 72 },
    ]);
    expect(soundingIds(spans.notes, 1.5, 2)).toEqual(['b', 'c']);
    expect(soundingIds(spans.notes, 2.5, 2)).toEqual([]);
  });

  it('maps a playback time to the written score through the unrolled bars', () => {
    const measures = [0, 1].map((index) => ({
      index,
      number: index + 1,
      tick: index * 1440,
      ticks: 1440,
      startRepeat: false,
      endRepeat: 0,
      markers: [],
      jump: null,
      sectionEnd: false,
      beat: 480,
    }));
    const perf = {
      bars: [
        { measure: 0, number: 1, start: 0, end: 3 },
        { measure: 1, number: 2, start: 3, end: 6 },
        { measure: 0, number: 1, start: 6, end: 9 },
      ],
    } as unknown as Performance;
    expect(scoreQuarter(perf, measures, [0, 3], 4.5)).toEqual({ measure: 1, q: 4.5 });
    expect(scoreQuarter(perf, measures, [0, 3], 7.5)).toEqual({ measure: 0, q: 1.5 });
  });

  it('computes the next-pass speed percent hint and hides it once at or above target', () => {
    expect(rampNextPercent(0.1, { step: 0.01, target: 1, mode: 'relative' })).toBe(10.1);
    expect(rampNextPercent(0.5, { step: 0.05, target: 0.55, mode: 'relative' })).toBe(52.5);
    expect(rampNextPercent(0.54, { step: 0.05, target: 0.55, mode: 'relative' })).toBe(55);
    expect(rampNextPercent(0.55, { step: 0.05, target: 0.55, mode: 'relative' })).toBeNull();
    expect(rampNextPercent(0.8, { step: 0.05, target: 0.55, mode: 'relative' })).toBeNull();
  });

  it('still advances on the smallest relative step the box now takes', () => {
    expect(nextPassSpeed(0.465, { step: 0.00001, target: 0.5, mode: 'relative' })).toBe(0.4650047);
    expect(rampNextPercent(0.465, { step: 0.00001, target: 0.5, mode: 'relative' })).toBe(46.50047);
  });

  it('computes the next-pass hint in fixed mode as the speed plus the step', () => {
    expect(rampNextPercent(0.465, { step: 0.0025, target: 0.5, mode: 'fixed' })).toBe(46.75);
    expect(rampNextPercent(0.6, { step: 0.01, target: 1, mode: 'fixed' })).toBe(61);
    expect(rampNextPercent(0.5, { step: 0.05, target: 0.52, mode: 'fixed' })).toBe(52);
    expect(rampNextPercent(0.52, { step: 0.05, target: 0.52, mode: 'fixed' })).toBeNull();
  });

  it('is at the target exactly when the speed has reached it, in either mode', () => {
    const relative = { step: 0.05, target: 0.55, mode: 'relative' } as const;
    const fixed = { step: 0.01, target: 0.52, mode: 'fixed' } as const;
    expect(rampAtTarget(0.5, relative)).toBe(false);
    expect(rampAtTarget(0.549, relative)).toBe(false);
    expect(rampAtTarget(0.55, relative)).toBe(true);
    expect(rampAtTarget(0.8, relative)).toBe(true);
    expect(rampAtTarget(0.51, fixed)).toBe(false);
    expect(rampAtTarget(0.52, fixed)).toBe(true);
  });

  it('is at the target whenever there is no next-pass hint because of it', () => {
    const ramp = { step: 0.05, target: 0.55, mode: 'relative' } as const;
    for (const speed of [0.5, 0.54, 0.55, 0.8])
      expect(rampAtTarget(speed, ramp)).toBe(rampNextPercent(speed, ramp) === null);
  });
});
