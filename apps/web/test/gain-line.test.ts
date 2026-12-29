import { describe, expect, it } from 'vitest';
import { GainLine, GLIDE_SECONDS, type GainPoint } from '../src/music/gain-line.ts';

const POINTS: readonly GainPoint[] = [
  [1, 1],
  [2, 0.5],
  [3, 1],
];
const STEP = 0.001;
const BIGGEST_STEP = 0.05;

interface Move {
  isLine: boolean;
  value: number;
  at: number;
}

function timeline() {
  let moves: Move[] = [];
  const param = {
    cancelScheduledValues: (at: number) => {
      moves = moves.filter((move) => move.at < at);
    },
    setValueAtTime: (value: number, at: number) => moves.push({ isLine: false, value, at }),
    linearRampToValueAtTime: (value: number, at: number) => moves.push({ isLine: true, value, at }),
  };
  const heardAt = (time: number): number => {
    const next = moves.find((move) => move.at > time);
    const before = moves.findLast((move) => move.at <= time) ?? { value: 1, at: 0 };
    if (!next?.isLine) return before.value;
    const share = (time - before.at) / (next.at - before.at);
    return before.value + (next.value - before.value) * share;
  };
  return { line: new GainLine(param as unknown as AudioParam), heardAt };
}

function biggestStep(heardAt: (time: number) => number, from: number, to: number): number {
  let biggest = 0;
  for (let time = from; time < to; time += STEP)
    biggest = Math.max(biggest, Math.abs(heardAt(time + STEP) - heardAt(time)));
  return biggest;
}

describe('the level of a performance while it is changed', () => {
  it('is exact from the first moment when nothing sounded before', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 1.5, 10, 9.94);
    expect(heardAt(10)).toBeCloseTo(0.75, 9);
    expect(heardAt(10.5)).toBeCloseTo(0.5, 9);
    expect(heardAt(11)).toBeCloseTo(0.75, 9);
  });

  it('glides to a fixed level in a moment, without a step', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 0, 10, 9.94);
    line.hold(0.4, 11.5, 11.5);
    expect(heardAt(11.5)).toBeCloseTo(0.75, 9);
    expect(heardAt(11.5 + GLIDE_SECONDS + STEP)).toBeCloseTo(0.4, 9);
    expect(heardAt(13)).toBeCloseTo(0.4, 9);
    expect(biggestStep(heardAt, 11.4, 11.6)).toBeLessThan(BIGGEST_STEP);
  });

  it('has arrived when the music starts again after a jump, and the old line runs on until then', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 0, 10, 9.94);
    line.follow(POINTS, 2.5, 11.36, 11.3);
    expect(heardAt(11.32)).toBeCloseTo(0.84, 9);
    expect(heardAt(11.36)).toBeCloseTo(0.75, 9);
    expect(heardAt(11.61)).toBeCloseTo(0.875, 9);
    expect(heardAt(12)).toBeCloseTo(1, 9);
    expect(biggestStep(heardAt, 11.3, 12)).toBeLessThan(BIGGEST_STEP);
  });

  it('is a share of the whole line in another key, also before the first point and after the last', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 0, 10, 9.94, 0.8);
    expect(heardAt(10.5)).toBeCloseTo(0.8, 9);
    expect(heardAt(12)).toBeCloseTo(0.4, 9);
    expect(heardAt(20)).toBeCloseTo(0.8, 9);
  });

  it('never steps when the key is changed while it plays, and is exact again when it is changed back', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 0, 10, 9.94);
    line.follow(POINTS, 1.5, 11.56, 11.5, 0.8);
    expect(heardAt(11.56)).toBeCloseTo(0.6, 9);
    expect(heardAt(12.06)).toBeCloseTo(0.4, 9);
    line.follow(POINTS, 2, 12.12, 12.06);
    expect(heardAt(12.12)).toBeCloseTo(0.5, 9);
    expect(heardAt(12.62)).toBeCloseTo(0.75, 9);
    expect(biggestStep(heardAt, 11.4, 12.7)).toBeLessThan(BIGGEST_STEP);
  });

  it('never steps when it is changed again in the middle of a glide', () => {
    const { line, heardAt } = timeline();
    line.follow(POINTS, 0, 10, 9.94);
    line.hold(0.4, 11, 11);
    line.follow(POINTS, 1, 11.01, 11.01);
    expect(biggestStep(heardAt, 10.9, 11.2)).toBeLessThan(BIGGEST_STEP);
    expect(heardAt(11.51)).toBeCloseTo(0.75, 9);
  });
});
