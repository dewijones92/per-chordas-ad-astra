import { describe, expect, it } from 'vitest';
import { TakeRecorder } from '../src/music/take.ts';

interface Extra {
  speed?: number;
  transpose?: number;
  loop?: { start: number; end: number } | null;
}

function recorder(from = 0, extra: Extra = {}): TakeRecorder {
  const r = new TakeRecorder();
  r.begin({ from, speed: 1, loop: null, transpose: 0, ...extra });
  return r;
}

describe('a take being recorded', () => {
  it('pairs each key down with its key up, in song seconds', () => {
    const r = recorder();
    r.down(60, 90, 1);
    r.up(60, 1.5);
    const take = r.finish(3);
    expect(take.notes).toEqual([{ pitch: 60, velocity: 90, start: 1, end: 1.5 }]);
  });

  it('lists notes by when they started, however they were released', () => {
    const r = recorder();
    r.down(60, 80, 1);
    r.down(64, 70, 1.2);
    r.up(64, 1.4);
    r.up(60, 2);
    const take = r.finish(3);
    expect(take.notes.map((n) => [n.pitch, n.start, n.end])).toEqual([
      [60, 1, 2],
      [64, 1.2, 1.4],
    ]);
  });

  it('closes a key that is pressed again before it was let go, at the new press', () => {
    const r = recorder();
    r.down(60, 80, 1);
    r.down(60, 85, 2);
    const take = r.finish(3);
    expect(take.notes.map((n) => [n.pitch, n.velocity, n.start, n.end])).toEqual([
      [60, 80, 1, 2],
      [60, 85, 2, 3],
    ]);
  });

  it('ignores a key up that has no key down', () => {
    const r = recorder();
    r.up(60, 1);
    r.down(62, 80, 2);
    r.up(62, 2.5);
    expect(r.finish(4).notes).toHaveLength(1);
  });

  it('closes a stuck key where the take finishes', () => {
    const r = recorder();
    r.down(60, 90, 1);
    const take = r.finish(2.5);
    expect(take.notes).toEqual([{ pitch: 60, velocity: 90, start: 1, end: 2.5 }]);
    expect(take.to).toBe(2.5);
  });

  it('counts the notes so far, held ones included', () => {
    const r = recorder();
    expect(r.count).toBe(0);
    r.down(60, 90, 1);
    expect(r.count).toBe(1);
    r.up(60, 1.2);
    r.down(62, 90, 1.5);
    expect(r.count).toBe(2);
  });

  it('keeps where it started and how it was played, so it can be heard the same way', () => {
    const r = recorder(2, { speed: 0.5, transpose: 3, loop: { start: 2, end: 6 } });
    r.down(60, 90, 2.5);
    r.up(60, 2.7);
    const take = r.finish(6);
    expect(take.from).toBe(2);
    expect(take.to).toBe(6);
    expect(take.speed).toBe(0.5);
    expect(take.transpose).toBe(3);
    expect(take.loop).toEqual({ start: 2, end: 6 });
    expect(take.notes).toEqual([{ pitch: 60, velocity: 90, start: 2.5, end: 2.7 }]);
  });

  it('records the song position it is given, whatever the speed', () => {
    const r = recorder(0, { speed: 0.25 });
    r.down(60, 90, 1.25);
    r.up(60, 1.5);
    expect(r.finish(2).notes).toEqual([{ pitch: 60, velocity: 90, start: 1.25, end: 1.5 }]);
  });

  it('is empty when nothing was played', () => {
    const take = recorder().finish(5);
    expect(take.notes).toEqual([]);
    expect(take.to).toBe(5);
  });
});

describe('a take recorded over a loop', () => {
  const loop = { start: 2, end: 4 };

  it('keeps only the last pass', () => {
    const r = recorder(2, { loop });
    r.down(60, 80, 2.5);
    r.up(60, 3);
    r.wrap(2);
    r.down(62, 80, 2.5);
    r.up(62, 2.8);
    const take = r.finish(4);
    expect(take.notes.map((n) => n.pitch)).toEqual([62]);
    expect(take.from).toBe(2);
  });

  it('carries a key held across the wrap into the new pass, from the loop start', () => {
    const r = recorder(2, { loop });
    r.down(60, 80, 3.5);
    r.wrap(2);
    r.up(60, 2.4);
    const take = r.finish(4);
    expect(take.notes).toEqual([{ pitch: 60, velocity: 80, start: 2, end: 2.4 }]);
  });

  it('counts only the notes of the pass it is on', () => {
    const r = recorder(2, { loop });
    r.down(60, 80, 2.5);
    r.up(60, 3);
    r.down(62, 80, 3.2);
    r.up(62, 3.4);
    expect(r.count).toBe(2);
    r.wrap(2);
    expect(r.count).toBe(0);
  });
});
