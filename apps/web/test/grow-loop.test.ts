import { makeMscx, PIANO_WALTZ } from '@pcaa/fixtures';
import type { LoopRange } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { firstSpan, GrowLoop, grown, growProgress, isWhole } from '../src/music/grow-loop.ts';
import { parseScoreText } from '../src/music/load.ts';
import { buildPerformance } from '../src/music/performance.ts';

const perf = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50')));

function walk(
  goal: LoopRange,
  by: 'bar' | 'beat',
  dir: 'forward' | 'backward',
  limit = 20,
): LoopRange[] {
  const spans = [firstSpan(goal, by, dir, perf)];
  while (!isWhole(spans.at(-1)!, goal, perf) && spans.length < limit) {
    spans.push(grown(spans.at(-1)!, goal, by, dir, perf));
  }
  return spans;
}

describe('growing a loop a bar at a time', () => {
  const goal: LoopRange = { from: 0, to: 2 };

  it('starts at the first bar and adds the next one each time, forward', () => {
    expect(walk(goal, 'bar', 'forward')).toEqual([
      { from: 0, to: 0 },
      { from: 0, to: 1 },
      { from: 0, to: 2 },
    ]);
  });

  it('starts at the last bar and adds the one before, backward', () => {
    expect(walk(goal, 'bar', 'backward')).toEqual([
      { from: 2, to: 2 },
      { from: 1, to: 2 },
      { from: 0, to: 2 },
    ]);
  });

  it('stops at the goal and stays there', () => {
    expect(isWhole(goal, goal, perf)).toBe(true);
    expect(grown(goal, goal, 'bar', 'forward', perf)).toEqual(goal);
    expect(grown(goal, goal, 'bar', 'backward', perf)).toEqual(goal);
    expect(isWhole({ from: 0, to: 1 }, goal, perf)).toBe(false);
  });

  it('is whole at once when the goal is a single bar', () => {
    const one: LoopRange = { from: 1, to: 1 };
    expect(firstSpan(one, 'bar', 'forward', perf)).toEqual(one);
    expect(firstSpan(one, 'bar', 'backward', perf)).toEqual(one);
    expect(isWhole(firstSpan(one, 'bar', 'forward', perf), one, perf)).toBe(true);
  });

  it('counts a bar written out as its full beats the same as a whole bar', () => {
    expect(isWhole({ from: 0, to: 2, toBeat: 3 }, goal, perf)).toBe(true);
    expect(isWhole({ from: 0, to: 2, fromBeat: 0 }, goal, perf)).toBe(true);
  });

  it('grows through a repeat by the order the bars are played, not by their numbers', () => {
    const across: LoopRange = { from: 1, to: 3 };
    const spans = walk(across, 'bar', 'forward');
    expect(spans).toEqual([
      { from: 1, to: 1 },
      { from: 1, to: 2 },
      { from: 1, to: 3 },
    ]);
    expect(spans.map((s) => [perf.bars[s.from]?.number, perf.bars[s.to]?.number])).toEqual([
      [2, 2],
      [2, 1],
      [2, 3],
    ]);
  });
});

describe('growing a loop a beat at a time', () => {
  const goal: LoopRange = { from: 0, to: 2 };

  it('starts at the first beat and adds one, carrying over into the next bar, forward', () => {
    const spans = walk(goal, 'beat', 'forward');
    expect(spans.slice(0, 5)).toEqual([
      { from: 0, to: 0, toBeat: 1 },
      { from: 0, to: 0, toBeat: 2 },
      { from: 0, to: 0 },
      { from: 0, to: 1, toBeat: 1 },
      { from: 0, to: 1, toBeat: 2 },
    ]);
    expect(spans).toHaveLength(9);
    expect(spans.at(-1)).toEqual(goal);
  });

  it('starts at the last beat and adds the one before, carrying back into the bar before, backward', () => {
    const spans = walk(goal, 'beat', 'backward');
    expect(spans.slice(0, 5)).toEqual([
      { from: 2, to: 2, fromBeat: 2 },
      { from: 2, to: 2, fromBeat: 1 },
      { from: 2, to: 2 },
      { from: 1, to: 2, fromBeat: 2 },
      { from: 1, to: 2, fromBeat: 1 },
    ]);
    expect(spans).toHaveLength(9);
    expect(spans.at(-1)).toEqual(goal);
  });

  it('is whole at once when the goal is a single beat', () => {
    const beat: LoopRange = { from: 1, to: 1, fromBeat: 1, toBeat: 2 };
    expect(firstSpan(beat, 'beat', 'forward', perf)).toEqual(beat);
    expect(firstSpan(beat, 'beat', 'backward', perf)).toEqual(beat);
  });
});

describe('growing a loop that starts and ends inside a bar', () => {
  const goal: LoopRange = { from: 0, to: 1, fromBeat: 1, toBeat: 2 };

  it('adds a bar at a time without going past either end of the goal, forward', () => {
    expect(walk(goal, 'bar', 'forward')).toEqual([{ from: 0, to: 0, fromBeat: 1 }, goal]);
  });

  it('adds a bar at a time without going past either end of the goal, backward', () => {
    expect(walk(goal, 'bar', 'backward')).toEqual([{ from: 1, to: 1, toBeat: 2 }, goal]);
  });
});

describe('how much of the goal the span covers', () => {
  const counts = (goal: LoopRange, by: 'bar' | 'beat', dir: 'forward' | 'backward' = 'forward') =>
    walk(goal, by, dir).map((span) => growProgress(span, goal, by, perf));

  it('counts bars played, one more each step, forward and backward', () => {
    const goal: LoopRange = { from: 0, to: 2 };
    const expected = [1, 2, 3].map((done) => ({ unit: 'bar', done, total: 3 }));
    expect(counts(goal, 'bar')).toEqual(expected);
    expect(counts(goal, 'bar', 'backward')).toEqual(expected);
  });

  it('counts a repeated bar each time it is played, not by its printed number', () => {
    const goal: LoopRange = { from: 1, to: 3 };
    expect(perf.bars[2]?.number).toBe(perf.bars[0]?.number);
    expect(counts(goal, 'bar')).toEqual([
      { unit: 'bar', done: 1, total: 3 },
      { unit: 'bar', done: 2, total: 3 },
      { unit: 'bar', done: 3, total: 3 },
    ]);
  });

  it('counts beats when growing by the beat, carrying over into the next bar', () => {
    const goal: LoopRange = { from: 0, to: 2 };
    const steps = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const found = counts(goal, 'beat');
    expect(found.map((c) => c.done)).toEqual(steps);
    expect(found.every((c) => c.unit === 'beat' && c.total === 9)).toBe(true);
    expect(counts(goal, 'beat', 'backward').map((c) => c.done)).toEqual(steps);
  });

  it('counts beats when the goal starts or ends inside a bar, even growing by the bar', () => {
    const goal: LoopRange = { from: 0, to: 1, fromBeat: 1, toBeat: 2 };
    expect(counts(goal, 'bar')).toEqual([
      { unit: 'beat', done: 2, total: 4 },
      { unit: 'beat', done: 4, total: 4 },
    ]);
  });

  it('counts a whole-bar span of a beat goal in beats', () => {
    const goal: LoopRange = { from: 0, to: 1, toBeat: 2 };
    expect(growProgress({ from: 0, to: 0 }, goal, 'bar', perf)).toEqual({
      unit: 'beat',
      done: 3,
      total: 5,
    });
  });
});

describe('the span a loop is growing through', () => {
  const goal: LoopRange = { from: 0, to: 2 };

  it('starts at the first span and hands the same span back for the same goal and settings', () => {
    const grow = new GrowLoop();
    expect(grow.span).toBeNull();
    expect(grow.begin(goal, 'bar', 'forward', perf)).toEqual({ from: 0, to: 0 });
    grow.advance(true, goal, 'bar', 'forward', perf);
    expect(grow.begin(goal, 'bar', 'forward', perf)).toEqual({ from: 0, to: 1 });
    expect(grow.span).toEqual({ from: 0, to: 1 });
  });

  it('grows after a clean pass, holds after one that was not, and reports when it reaches the goal', () => {
    const grow = new GrowLoop();
    grow.begin(goal, 'bar', 'forward', perf);
    expect(grow.advance(false, goal, 'bar', 'forward', perf)).toEqual({
      from: { from: 0, to: 0 },
      to: { from: 0, to: 0 },
      grew: false,
      whole: false,
    });
    expect(grow.advance(true, goal, 'bar', 'forward', perf)).toEqual({
      from: { from: 0, to: 0 },
      to: { from: 0, to: 1 },
      grew: true,
      whole: false,
    });
    expect(grow.advance(true, goal, 'bar', 'forward', perf)).toEqual({
      from: { from: 0, to: 1 },
      to: { from: 0, to: 2 },
      grew: true,
      whole: true,
    });
    expect(grow.advance(true, goal, 'bar', 'forward', perf)).toMatchObject({
      grew: false,
      whole: true,
    });
  });

  it('starts again at one step when the goal, the settings, a reset or a stop say so', () => {
    const grow = new GrowLoop();
    grow.begin(goal, 'bar', 'forward', perf);
    grow.advance(true, goal, 'bar', 'forward', perf);
    expect(grow.begin({ from: 0, to: 3 }, 'bar', 'forward', perf)).toEqual({ from: 0, to: 0 });
    grow.advance(true, { from: 0, to: 3 }, 'bar', 'forward', perf);
    expect(grow.begin({ from: 0, to: 3 }, 'bar', 'backward', perf)).toEqual({ from: 3, to: 3 });
    grow.advance(true, { from: 0, to: 3 }, 'bar', 'backward', perf);
    expect(grow.reset('seek outside the span')).toBe(true);
    expect(grow.span).toBeNull();
    expect(grow.begin({ from: 0, to: 3 }, 'bar', 'backward', perf)).toEqual({ from: 3, to: 3 });
    grow.advance(true, { from: 0, to: 3 }, 'bar', 'backward', perf);
    grow.stop('grow switched off');
    expect(grow.span).toBeNull();
    expect(grow.reset('nothing to reset')).toBe(false);
    expect(grow.begin({ from: 0, to: 3 }, 'bar', 'backward', perf)).toEqual({ from: 3, to: 3 });
  });

  it('tells its listeners each time the span changes', () => {
    const grow = new GrowLoop();
    const seen: number[] = [];
    const stop = grow.subscribe(() => seen.push(grow.getVersion()));
    grow.begin(goal, 'bar', 'forward', perf);
    grow.advance(true, goal, 'bar', 'forward', perf);
    stop();
    grow.advance(true, goal, 'bar', 'forward', perf);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBeGreaterThan(seen[0] ?? Infinity);
  });
});
