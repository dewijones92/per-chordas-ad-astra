import { describe, expect, it } from 'vitest';
import { assignHands, handLanes, LEFT_OUT, thinOctaves } from '../src/music/hands.ts';
import type { PassRecord } from '../src/music/pass-record.ts';
import type { PerfNote } from '../src/music/performance.ts';
import type { HandSide } from '../src/music/suggest-fingering.ts';
import {
  CHORD_WINDOW_MS,
  concealedFrom,
  EARLY_SECONDS,
  playerLanes,
  playerSides,
  WaitSession,
  waitTargets,
} from '../src/music/wait-for-me.ts';

const note = (pitch: number, start: number, staff = 0): PerfNote => ({
  pitch,
  start,
  end: start + 0.4,
  staff,
  velocity: 80,
  bar: 0,
  grace: false,
});

const everything = () => true;

describe('who plays what', () => {
  it('has you play every shown lane when nothing is muted', () => {
    expect([...playerLanes([0, 1], [], [])]).toEqual([0, 1]);
  });

  it('has you play only the muted lanes when some are muted, so the app keeps the rest', () => {
    expect([...playerLanes([0, 1], [], [1])]).toEqual([1]);
  });

  it('leaves a hidden lane to the app, even when it is muted', () => {
    expect([...playerLanes([0, 1], [0], [])]).toEqual([1]);
    expect([...playerLanes([0, 1], [1], [1])]).toEqual([0]);
  });

  it('never asks for notes the thin-octaves filter left out', () => {
    expect([...playerLanes([0, 1, LEFT_OUT], [], [])]).toEqual([0, 1]);
  });
});

describe('the notes to wait for', () => {
  it('groups notes that start together into one chord, lowest first, without duplicates', () => {
    const targets = waitTargets(
      [note(64, 0), note(60, 0.01), note(60, 0, 1), note(67, 0.5)],
      everything,
      0,
    );
    expect(targets).toMatchObject([
      { at: 0, pitches: [60, 64] },
      { at: 0.5, pitches: [67] },
    ]);
  });

  it('asks for the sounding pitch after transposing', () => {
    expect(waitTargets([note(60, 0), note(64, 0)], everything, 2)).toMatchObject([
      { at: 0, pitches: [62, 66] },
    ]);
    expect(waitTargets([note(60, 0)], everything, -5)).toMatchObject([{ at: 0, pitches: [55] }]);
  });

  it('skips notes that are not yours, and a moment with none of yours', () => {
    const notes = [note(60, 0, 0), note(40, 0, 1), note(41, 0.5, 1), note(62, 1, 0)];
    const mine = (n: PerfNote) => n.staff === 0;
    expect(waitTargets(notes, mine, 0)).toMatchObject([
      { at: 0, pitches: [60] },
      { at: 1, pitches: [62] },
    ]);
  });
});

describe('with the hands split and thin octaves on', () => {
  const names = { right: 'Right', left: 'Left' };

  function targetsFor(hidden: number[], muted: number[]) {
    const lower = note(57, 0);
    const upper = note(69, 0);
    const bass = note(43, 0);
    const later = [note(60, 0.5), note(64, 0.5)];
    const all = [bass, lower, upper, ...later];
    const left = thinOctaves(all);
    const kept = all.filter((n) => !left.has(n));
    const lanes = handLanes(assignHands(kept), names, names);
    const mine = playerLanes(
      lanes.lanes.map((l) => l.index),
      hidden,
      muted,
    );
    return {
      lower,
      lanes,
      targets: waitTargets(all, (n) => mine.has(lanes.laneOf(n)), 0),
    };
  }

  it('never waits for the lower copy of an octave that was thinned out', () => {
    const { lower, lanes, targets } = targetsFor([], []);
    expect(lanes.laneOf(lower)).toBe(LEFT_OUT);
    expect(targets.flatMap((t) => t.pitches)).not.toContain(57);
    expect(targets[0]?.pitches).toEqual([43, 69]);
  });

  it('waits only for the right hand when the left hand is hidden, and the left when it is muted', () => {
    expect(targetsFor([1], []).targets.flatMap((t) => t.pitches)).not.toContain(43);
    const muted = targetsFor([], [1]).targets.flatMap((t) => t.pitches);
    expect(muted).toContain(43);
    expect(muted).not.toContain(69);
  });
});

describe('waiting at a note', () => {
  const session = (): WaitSession => {
    const s = new WaitSession();
    s.setTargets(
      [
        { at: 1, pitches: [60], notes: [] },
        { at: 2, pitches: [60, 64, 67], notes: [] },
        { at: 3, pitches: [72], notes: [] },
      ],
      0,
      0,
    );
    return s;
  };

  it('holds the music at the next target and moves on when its key is pressed', () => {
    const s = session();
    expect(s.limit()).toBe(1);
    s.arrive(1000);
    expect(s.waiting).toBe(true);
    expect(s.remaining()).toEqual([60]);
    expect(s.press(60, 1500, 1)).toEqual({ kind: 'correct', done: true });
    expect(s.waiting).toBe(false);
    expect(s.limit()).toBe(2);
    expect(s.snapshot(1500)).toMatchObject({ targets: 1, notes: 1, right: 1, wrong: 0 });
    expect(s.snapshot(1500).waitedMs).toBe(500);
  });

  it('needs every key of a chord, in any order', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    expect(s.press(67, 10, 2)).toEqual({ kind: 'correct', done: false });
    expect(s.remaining()).toEqual([60, 64]);
    expect(s.press(60, 20, 2)).toEqual({ kind: 'correct', done: false });
    expect(s.press(64, 30, 2)).toEqual({ kind: 'correct', done: true });
    expect(s.limit()).toBe(3);
  });

  it('lets go of a chord key pressed too long ago, so the chord must be played together', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    s.press(60, 0, 2);
    s.press(64, 100, 2);
    s.release(60);
    s.release(64);
    expect(s.press(67, CHORD_WINDOW_MS + 200, 2)).toEqual({ kind: 'correct', done: false });
    expect(s.remaining()).toEqual([60, 64]);
  });

  it('counts a chord key that is still held down, however long ago it was pressed', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    s.press(60, 0, 2);
    s.press(64, CHORD_WINDOW_MS + 500, 2);
    expect(s.remaining()).toEqual([67]);
    expect(s.press(67, CHORD_WINDOW_MS + 600, 2)).toEqual({ kind: 'correct', done: true });
  });

  it('forgets a chord key once it is let go and the window has passed', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    s.press(60, 0, 2);
    s.release(60);
    s.press(64, CHORD_WINDOW_MS + 500, 2);
    expect(s.remaining()).toEqual([60, 67]);
  });

  it('counts a wrong key without moving on, and the note is then not right first time', () => {
    const s = session();
    s.arrive(0);
    expect(s.press(61, 100, 1)).toEqual({ kind: 'wrong' });
    expect(s.press(62, 200, 1)).toEqual({ kind: 'wrong' });
    expect(s.waiting).toBe(true);
    expect(s.limit()).toBe(1);
    expect(s.press(60, 300, 1)).toEqual({ kind: 'correct', done: true });
    expect(s.snapshot(300)).toMatchObject({ notes: 1, right: 0, wrong: 2 });
  });

  it('counts the right notes of a chord only when no wrong key came first', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    s.press(61, 10, 2);
    s.press(60, 20, 2);
    s.press(64, 30, 2);
    s.press(67, 40, 2);
    expect(s.snapshot(40)).toMatchObject({ targets: 1, notes: 3, right: 0, wrong: 1 });
    s.arrive(100);
    s.press(72, 150, 3);
    expect(s.snapshot(150)).toMatchObject({ targets: 2, notes: 4, right: 1 });
  });

  it('accepts a key a little before the music arrives, so a good player never waits', () => {
    const s = session();
    expect(s.press(60, 100, 1 - EARLY_SECONDS / 2)).toEqual({ kind: 'correct', done: true });
    expect(s.waiting).toBe(false);
    expect(s.snapshot(100).waitedMs).toBe(0);
    s.arrive(500);
    expect(s.limit()).toBe(2);
  });

  it('ignores keys when the next note is still far away, and does not count them wrong', () => {
    const s = session();
    expect(s.press(99, 0, 0)).toEqual({ kind: 'ignored', why: 'too-early' });
    expect(s.snapshot(0).wrong).toBe(0);
  });

  it('ignores keys once there is nothing left to play', () => {
    const s = session();
    s.jumpTo(10, 0);
    expect(s.limit()).toBeNull();
    expect(s.press(60, 0, 10)).toEqual({ kind: 'ignored', why: 'nothing-to-play' });
    s.arrive(0);
    expect(s.waiting).toBe(false);
  });

  it('starts again from a loop start or a seek, forgetting a half-played chord', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    s.press(60, 0, 2);
    s.jumpTo(1, 50);
    expect(s.limit()).toBe(1);
    expect(s.waiting).toBe(false);
    expect(s.snapshot(50).waitedMs).toBe(50);
    s.jumpTo(2, 60);
    s.arrive(60);
    expect(s.remaining()).toEqual([60, 64, 67]);
  });

  it('keeps counting across a loop wrap, and keeps the time waited when paused mid-wait', () => {
    const s = session();
    s.arrive(1000);
    s.suspend(1400);
    expect(s.snapshot(9000).waitedMs).toBe(400);
    s.arrive(2000);
    expect(s.snapshot(2100).waitedMs).toBe(500);
    s.press(60, 2200, 1);
    expect(s.snapshot(2200).waitedMs).toBe(600);
  });

  it('records each target with its wrong presses and the time held there, and settles the pass at the wrap', () => {
    const s = new WaitSession(undefined, () => 0.75);
    s.setTargets(
      [
        { at: 1, pitches: [60], notes: [] },
        { at: 2, pitches: [60, 64], notes: [] },
      ],
      0,
      0,
    );
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    s.arrive(1000);
    s.press(61, 1100, 1);
    s.press(62, 1200, 1);
    s.press(60, 1500, 1);
    s.arrive(2000);
    s.press(60, 2100, 2);
    s.press(64, 2200, 2);
    expect(passes).toEqual([]);
    s.wrap({ start: 0, end: 3 }, 2300);
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ index: 0, from: 0, to: 3, speed: 0.75, ended: 'wrap' });
    expect(passes[0]?.judgements).toMatchObject([
      { at: 1, pitch: 60, wrongs: 2, waitedMs: 500, offsetMs: null },
      { at: 2, pitch: 60, wrongs: 0, waitedMs: 200 },
    ]);
    expect(s.limit()).toBe(1);
    s.arrive(3000);
    s.press(60, 3100, 1);
    s.finish(3200);
    expect(passes.map((p) => [p.index, p.ended, p.judgements.length])).toEqual([
      [0, 'wrap', 2],
      [1, 'finish', 1],
    ]);
  });

  it('closes a half-played pass when the player jumps, and an empty one not at all', () => {
    const s = session();
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    s.jumpTo(0, 0);
    expect(passes).toEqual([]);
    s.arrive(0);
    s.press(60, 10, 1);
    s.jumpTo(2, 20);
    expect(passes.map((p) => [p.ended, p.to, p.judgements.length])).toEqual([['jump', 1, 1]]);
  });

  it('keeps its stats when the notes it waits for change, and clears them on reset', () => {
    const s = session();
    s.arrive(0);
    s.press(60, 100, 1);
    s.setTargets([{ at: 1, pitches: [62], notes: [] }], 1, 200);
    expect(s.snapshot(200)).toMatchObject({ targets: 1, right: 1 });
    s.finish(300);
    expect(s.finished).toBe(true);
    s.reset();
    expect(s.finished).toBe(false);
    expect(s.snapshot(300)).toEqual({
      targets: 0,
      notes: 0,
      right: 0,
      wrong: 0,
      waitedMs: 0,
      recalled: 0,
      memoryTargets: 0,
    });
  });
});

describe('judging the pass so far', () => {
  const loop = { start: 0, end: 4 };
  const targets = [
    { at: 1, pitches: [60], notes: [] },
    { at: 2, pitches: [60, 64], notes: [] },
    { at: 3, pitches: [72], notes: [] },
  ];
  const open = (): WaitSession => {
    const s = new WaitSession();
    s.setTargets(targets, 0, 0);
    return s;
  };

  it('calls a pass clean when every target was played with no wrong key', () => {
    const s = open();
    s.arrive(1000);
    s.press(60, 1100, 1);
    s.arrive(2000);
    s.press(60, 2100, 2);
    s.press(64, 2200, 2);
    s.arrive(3000);
    s.press(72, 3100, 3);
    expect(s.check(loop)).toEqual({
      clean: true,
      whole: true,
      judged: 3,
      accuracy: 1,
      empty: false,
    });
  });

  it('does not call a pass clean when a wrong key was pressed, even one put right afterwards', () => {
    const s = open();
    s.arrive(1000);
    s.press(61, 1100, 1);
    s.press(60, 1200, 1);
    expect(s.check(loop)).toMatchObject({ clean: false, whole: true, judged: 1, accuracy: 0 });
  });

  it('does not call a pass clean when a wrong key is pressed at the target still being waited for', () => {
    const s = open();
    s.arrive(1000);
    s.press(61, 1100, 1);
    expect(s.check(loop)).toMatchObject({ clean: false, judged: 0 });
  });

  it('does not call a pass whole that began after the span start', () => {
    const s = open();
    s.jumpTo(1.5, 0);
    expect(s.check(loop)).toMatchObject({ clean: false, whole: false });
  });

  it('says so when none of the targets are inside the span', () => {
    expect(open().check({ start: 10, end: 12 }).empty).toBe(true);
  });

  it('closes the pass with the span that ended and starts the next one at the new span start', () => {
    const s = open();
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    s.arrive(1000);
    s.press(60, 1100, 1);
    s.wrap({ start: 0, end: 1.5 }, 1200, { start: 1.5, end: 4 });
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ from: 0, to: 1.5, ended: 'wrap' });
    expect(s.limit()).toBe(2);
    expect(s.check({ start: 1.5, end: 4 })).toMatchObject({ whole: true, judged: 0 });
  });
});

describe('playing from memory', () => {
  const targets = [
    { at: 1, pitches: [60], notes: [] },
    { at: 2, pitches: [60, 64, 67], notes: [] },
    { at: 3, pitches: [72], notes: [] },
  ];
  const memorySession = (clock: () => number = () => 0): WaitSession => {
    const s = new WaitSession(clock);
    s.setTargets(targets, 0, 0);
    s.setMemory(true);
    return s;
  };

  it('hides the keys to press and everything from the next target on, until it is revealed', () => {
    const s = memorySession();
    s.arrive(1000);
    expect(s.view()).toMatchObject({
      waiting: true,
      concealFrom: 1,
      revealed: false,
      expected: [],
    });
  });

  it('shows nothing different while memory is off', () => {
    const s = new WaitSession();
    s.setTargets(targets, 0, 0);
    s.arrive(1000);
    expect(s.view()).toMatchObject({ concealFrom: null, revealed: false, expected: [60] });
  });

  it('hides nothing once every target has been played', () => {
    const s = memorySession();
    s.jumpTo(10, 0);
    expect(s.view()).toMatchObject({ concealFrom: null, revealed: false });
  });

  it('reveals the target on a wrong key, showing its keys and hiding only what comes after it', () => {
    const s = memorySession();
    s.arrive(1000);
    expect(s.press(61, 1100, 1)).toEqual({ kind: 'wrong' });
    expect(s.view()).toMatchObject({ revealed: true, expected: [60], concealFrom: 2 });
  });

  it('reveals the target after four seconds held at it, and not a moment sooner', () => {
    let now = 0;
    const s = memorySession(() => now);
    now = 1000;
    s.arrive(1000);
    now = 4999;
    expect(s.view().revealed).toBe(false);
    now = 5000;
    expect(s.view()).toMatchObject({ revealed: true, expected: [60], concealFrom: 2 });
  });

  it('adds up the time held at a target across a pause', () => {
    let now = 0;
    const s = memorySession(() => now);
    s.arrive(0);
    s.suspend(3000);
    now = 3000;
    expect(s.view().revealed).toBe(false);
    s.arrive(10_000);
    now = 10_999;
    expect(s.view().revealed).toBe(false);
    now = 11_000;
    expect(s.view().revealed).toBe(true);
  });

  it('counts a target as recalled only when it was played with no wrong key and no reveal', () => {
    let now = 0;
    const s = memorySession(() => now);
    now = 1000;
    s.arrive(1000);
    s.press(60, 1200, 1);
    expect(s.snapshot(1200)).toMatchObject({ memoryTargets: 1, recalled: 1 });
    now = 2000;
    s.arrive(2000);
    s.press(61, 2100, 2);
    s.press(60, 2200, 2);
    s.press(64, 2210, 2);
    s.press(67, 2220, 2);
    expect(s.snapshot(2220)).toMatchObject({ memoryTargets: 2, recalled: 1 });
    now = 3000;
    s.arrive(3000);
    now = 7000;
    s.press(72, 7100, 3);
    expect(s.snapshot(7100)).toMatchObject({ targets: 3, memoryTargets: 3, recalled: 1 });
  });

  it('counts a chord played cleanly once, not once per key', () => {
    const s = memorySession();
    s.jumpTo(2, 0);
    s.arrive(2000);
    s.press(60, 2100, 2);
    s.press(64, 2110, 2);
    s.press(67, 2120, 2);
    expect(s.snapshot(2120)).toMatchObject({ memoryTargets: 1, recalled: 1 });
  });

  it('counts nothing as recalled while memory is off', () => {
    const s = new WaitSession();
    s.setTargets(targets, 0, 0);
    s.arrive(1000);
    s.press(60, 1100, 1);
    expect(s.snapshot(1100)).toMatchObject({ targets: 1, memoryTargets: 0, recalled: 0 });
  });

  it('hides everything again from the new position after a loop wrap, a seek and Start again', () => {
    const s = memorySession();
    const reveal = (at: number) => {
      s.arrive(at);
      s.press(61, at + 10, s.limit() ?? 0);
      expect(s.view().revealed).toBe(true);
    };
    reveal(1000);
    s.wrap({ start: 0, end: 4 }, 1100);
    expect(s.view()).toMatchObject({ revealed: false, concealFrom: 1, expected: [] });
    reveal(2000);
    s.jumpTo(2, 2100);
    expect(s.view()).toMatchObject({ revealed: false, concealFrom: 2 });
    reveal(3000);
    s.reset();
    expect(s.view().revealed).toBe(false);
  });

  it('marks a revealed target in the pass record, so its bar turns hot', () => {
    const s = memorySession();
    const passes: PassRecord[] = [];
    s.onPass = (pass) => passes.push(pass);
    s.arrive(1000);
    s.press(60, 1100, 1);
    s.arrive(2000);
    s.press(61, 2100, 2);
    s.press(60, 2200, 2);
    s.press(64, 2210, 2);
    s.press(67, 2220, 2);
    s.finish(2300);
    expect(passes).toHaveLength(1);
    expect(passes[0]?.judgements.map((j) => j.revealed === true)).toEqual([false, true]);
  });

  it('does not call a pass clean when a target was revealed by waiting, even with no wrong key', () => {
    const s = memorySession();
    s.arrive(1000);
    s.press(60, 5000, 1);
    expect(s.check({ start: 0, end: 4 })).toMatchObject({ clean: false, judged: 1, accuracy: 0 });
  });
});

describe('which notes the memory mode hides', () => {
  const mine = (n: PerfNote) => n.staff === 0;

  it('hides nothing when nothing is concealed from', () => {
    expect(concealedFrom(null, mine)).toBeNull();
  });

  it('hides your notes from that moment on, and leaves earlier notes and other parts alone', () => {
    const hide = concealedFrom(1, mine);
    if (!hide) throw new Error('expected a predicate');
    expect(hide(note(60, 1))).toBe(true);
    expect(hide(note(60, 2.5))).toBe(true);
    expect(hide(note(60, 0.5))).toBe(false);
    expect(hide(note(40, 1.5, 1))).toBe(false);
  });

  it('names the hands whose notes are yours, so only their hand shapes are hidden', () => {
    const sideOf = (n: PerfNote): HandSide => (n.pitch < 60 ? 'left' : 'right');
    const notes = [note(72, 0), note(40, 0.5, 1)];
    expect([...playerSides(notes, mine, sideOf)]).toEqual(['right']);
    expect([...playerSides(notes, () => true, sideOf)].sort()).toEqual(['left', 'right']);
  });
});

describe('needing any one note of a chord (the microphone)', () => {
  const session = (): WaitSession => {
    const s = new WaitSession();
    s.setTargets(
      [
        { at: 1, pitches: [60], notes: [] },
        { at: 2, pitches: [60, 64, 67], notes: [] },
        { at: 3, pitches: [72], notes: [] },
      ],
      0,
      0,
    );
    return s;
  };

  it('needs every key of a chord by default', () => {
    const s = session();
    s.jumpTo(2, 0);
    s.arrive(0);
    expect(s.press(64, 10, 2)).toEqual({ kind: 'correct', done: false });
    expect(s.limit()).toBe(2);
  });

  it('completes a chord on any one of its notes once any is asked for', () => {
    const s = session();
    s.setNeed('any');
    s.jumpTo(2, 0);
    s.arrive(0);
    expect(s.press(64, 10, 2)).toEqual({ kind: 'correct', done: true });
    expect(s.limit()).toBe(3);
    expect(s.snapshot(10)).toMatchObject({ targets: 1, notes: 3, right: 3, wrong: 0 });
  });

  it('still counts a note that is not in the chord as wrong, and does not move on', () => {
    const s = session();
    s.setNeed('any');
    s.jumpTo(2, 0);
    s.arrive(0);
    expect(s.press(61, 10, 2)).toEqual({ kind: 'wrong' });
    expect(s.limit()).toBe(2);
    expect(s.snapshot(10)).toMatchObject({ targets: 0, wrong: 1 });
  });

  it('goes back to needing every key when all is asked for again', () => {
    const s = session();
    s.setNeed('any');
    s.setNeed('all');
    s.jumpTo(2, 0);
    s.arrive(0);
    expect(s.press(64, 10, 2)).toEqual({ kind: 'correct', done: false });
  });

  it('says which pitches the current target wants, waiting or not', () => {
    const s = session();
    expect(s.wanted()).toEqual([60]);
    s.jumpTo(2, 0);
    expect(s.wanted()).toEqual([60, 64, 67]);
    s.jumpTo(10, 0);
    expect(s.wanted()).toEqual([]);
  });
});
