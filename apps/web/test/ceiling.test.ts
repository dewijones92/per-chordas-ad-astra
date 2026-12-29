import { describe, expect, it } from 'vitest';
import { CEILING_KNEE, CEILING_REACH, ceilingCurve } from '../src/music/ceiling.ts';

const curve = ceilingCurve();
const STEP = 0.0007;
const ROUNDING = 1e-6;

function heard(level: number): number {
  const place = ((level / CEILING_REACH + 1) / 2) * (curve.length - 1);
  const kept = Math.min(curve.length - 1, Math.max(0, place));
  const below = Math.floor(kept);
  const from = curve[below] ?? Number.NaN;
  const to = curve[below + 1] ?? from;
  return from + (to - from) * (kept - below);
}

function levels(from: number, to: number): number[] {
  return Array.from({ length: Math.floor((to - from) / STEP) }, (_, i) => from + i * STEP);
}

describe('the ceiling at the end of the sound', () => {
  it('changes nothing at all up to 0.95, on both sides, and silence stays silence', () => {
    const changed = [...levels(-CEILING_KNEE, CEILING_KNEE), CEILING_KNEE].filter(
      (level) => Math.abs(heard(level) - level) > ROUNDING,
    );
    expect(changed).toEqual([]);
    expect(heard(0)).toBe(0);
  });

  it('never goes over full scale, however loud the piano is', () => {
    for (const level of levels(-6, 6)) expect(Math.abs(heard(level))).toBeLessThanOrEqual(1);
    expect(heard(1)).toBeGreaterThan(0.98);
    expect(heard(6)).toBeGreaterThan(0.999);
  });

  it('bends without a corner or a step, and louder never becomes softer', () => {
    const slopes = levels(0, CEILING_REACH - 2 * STEP).map(
      (level) => (heard(level + STEP) - heard(level)) / STEP,
    );
    expect(Math.min(...slopes)).toBeGreaterThanOrEqual(-ROUNDING);
    expect(Math.max(...slopes)).toBeLessThan(1.001);
    const corners = slopes.slice(1).map((slope, i) => Math.abs(slope - (slopes[i] ?? slope)));
    expect(Math.max(...corners)).toBeLessThan(0.05);
  });
});
