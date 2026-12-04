import { describe, expect, it } from 'vitest';
import { hotText } from '../src/music/BarStrip.tsx';
import type { PerfBar } from '../src/music/performance.ts';

const bar = (measure: number, number: number): PerfBar => ({
  measure,
  number,
  start: measure,
  end: measure + 1,
  beats: 3,
});

describe('the hot bars the strip reports', () => {
  const bars = [bar(0, 1), bar(1, 2), bar(0, 1), bar(2, 3)];

  it('lists bar number and level in play order, and nothing for a cool strip', () => {
    expect(hotText(bars, [0, 0, 0, 0])).toBe('');
    expect(hotText(bars, [0, 2, 0, 3])).toBe('2:2 3:3');
  });

  it('lists a bar played twice once, at the place it first comes', () => {
    expect(hotText(bars, [1, 0, 1, 0])).toBe('1:1');
  });
});
