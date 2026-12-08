import { makeMscx, PIANO_WALTZ } from '@pcaa/fixtures';
import { LOOPED_MAX_SPANS, type LoopRange, type LoopedSpan, type LoopedSpans } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { parseScoreText } from '../src/music/load.ts';
import {
  RIBBON_LANE_HEIGHT,
  RIBBON_LANES,
  RIBBON_ROW_PAD,
  RIBBON_MIN_WIDTH,
  creditSpan,
  type Credit,
  dayOf,
  layoutRibbons,
  occurrencesOf,
  passesToday,
  pruneSpans,
  rangeKey,
  ribbonAt,
  ribbonLaneAt,
  ribbonLevel,
  ribbonStateOf,
  ribbonX,
  ribbonsText,
  writtenRange,
} from '../src/music/loop-ribbons.ts';
import { buildPerformance } from '../src/music/performance.ts';

const bars = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50'))).bars;
const CELL = 22;
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 8, 12).getTime();
const NONE: ReadonlySet<string> = new Set();

function spanFor(loop: LoopRange, passes: number, last: number): [string, LoopedSpan] {
  const range = writtenRange(bars, loop);
  const key = rangeKey(bars, loop);
  if (!range || !key) throw new Error('loop is not on the score');
  return [key, { range, passes, top: 0.6, last, day: dayOf(last), dayPasses: 1 }];
}

function spansOf(entries: [string, LoopedSpan][]): LoopedSpans {
  return Object.fromEntries(entries);
}

function credit(
  spans: LoopedSpans,
  loop: LoopRange,
  speed: number,
  nowMs: number,
  pinned: ReadonlySet<string> = NONE,
): Credit {
  const result = creditSpan(spans, bars, loop, speed, nowMs, pinned);
  if (!result) throw new Error('the loop is not on the score');
  return result;
}

describe('the written identity of a loop', () => {
  it('shares one key between both times through a repeat, and tells apart different beats', () => {
    expect(bars.map((b) => b.measure)).toEqual([0, 1, 0, 2]);
    expect(rangeKey(bars, { from: 0, to: 0 })).toBe(rangeKey(bars, { from: 2, to: 2 }));
    expect(rangeKey(bars, { from: 0, to: 0, fromBeat: 1 })).toBe(
      rangeKey(bars, { from: 2, to: 2, fromBeat: 1 }),
    );
    expect(rangeKey(bars, { from: 0, to: 0 })).not.toBe(
      rangeKey(bars, { from: 0, to: 0, fromBeat: 1 }),
    );
    expect(rangeKey(bars, { from: 0, to: 1 })).not.toBe(rangeKey(bars, { from: 2, to: 3 }));
  });

  it('writes a whole bar edge as no beat and a mid-bar one as the beat', () => {
    expect(writtenRange(bars, { from: 0, to: 1 })).toEqual({ from: 0, to: 1, bars: 2 });
    expect(writtenRange(bars, { from: 0, to: 1, toBeat: 3 })).toEqual({ from: 0, to: 1, bars: 2 });
    expect(writtenRange(bars, { from: 2, to: 3, fromBeat: 1, toBeat: 2 })).toEqual({
      from: 0,
      to: 2,
      fromBeat: 1,
      toBeat: 2,
      bars: 2,
    });
    expect(writtenRange(bars, { from: 9, to: 9 })).toBeNull();
    expect(writtenRange(bars, { from: 2, to: 1 })).toBeNull();
  });

  it('finds every place in the play order a written range turns up', () => {
    const range = writtenRange(bars, { from: 0, to: 0 });
    expect(range && occurrencesOf(bars, range)).toEqual([
      { from: 0, to: 0 },
      { from: 2, to: 2 },
    ]);
    const mid = writtenRange(bars, { from: 0, to: 0, fromBeat: 1, toBeat: 2 });
    expect(mid && occurrencesOf(bars, mid)).toEqual([
      { from: 0, to: 0, fromBeat: 1, toBeat: 2 },
      { from: 2, to: 2, fromBeat: 1, toBeat: 2 },
    ]);
    const across = writtenRange(bars, { from: 0, to: 3 });
    expect(across && occurrencesOf(bars, across)).toEqual([{ from: 0, to: 3 }]);
    expect(occurrencesOf(bars, { from: 7, to: 7, bars: 1 })).toEqual([]);
  });
});

describe('counting whole rounds', () => {
  it('counts a stretch once per round, the repeat sharing the count, and keeps the fastest speed', () => {
    const first = credit({}, { from: 0, to: 0 }, 0.6, NOW);
    expect(first).toMatchObject({ outcome: 'new', passes: 1, movedFrom: null });
    const second = credit(first.spans, { from: 2, to: 2 }, 0.8, NOW + 1000);
    expect(second).toMatchObject({ outcome: 'counted', passes: 2, key: first.key });
    const third = credit(second.spans, { from: 0, to: 0 }, 0.5, NOW + 2000);
    expect(third.spans[third.key]).toMatchObject({
      passes: 3,
      top: 0.8,
      last: NOW + 2000,
      dayPasses: 3,
    });
    expect(Object.keys(third.spans)).toHaveLength(1);
  });

  it('starts today again on a new day while the all-time count carries on', () => {
    const a = credit({}, { from: 0, to: 1 }, 1, NOW);
    const b = credit(a.spans, { from: 0, to: 1 }, 1, NOW + 100);
    const c = credit(b.spans, { from: 0, to: 1 }, 1, NOW + DAY);
    const stored = c.spans[c.key];
    expect(stored).toMatchObject({ passes: 3, dayPasses: 1, day: dayOf(NOW + DAY) });
    expect(stored && passesToday(stored, NOW + DAY)).toBe(1);
    expect(stored && passesToday(stored, NOW + 3 * DAY)).toBe(0);
  });

  it('counts nothing for a range that is not on the score', () => {
    expect(creditSpan({}, bars, { from: 9, to: 9 }, 1, NOW, NONE)).toBeNull();
  });

  it('moves a ribbon to new ends within one beat of it, keeping its count', () => {
    const start = credit({}, { from: 0, to: 1 }, 1, NOW);
    const counted = credit(start.spans, { from: 0, to: 1 }, 1, NOW + 1);
    const moved = credit(counted.spans, { from: 0, to: 1, toBeat: 2 }, 1, NOW + 2);
    expect(moved).toMatchObject({ outcome: 'moved', passes: 3, movedFrom: start.key });
    expect(Object.keys(moved.spans)).toEqual([moved.key]);
    expect(moved.spans[moved.key]?.range).toEqual({ from: 0, to: 1, toBeat: 2, bars: 2 });
  });

  it('starts a new ribbon when the ends are more than a beat away, or the old ribbon is a hard bit', () => {
    const start = credit({}, { from: 0, to: 1 }, 1, NOW);
    const far = credit(start.spans, { from: 0, to: 1, toBeat: 1 }, 1, NOW);
    expect(far).toMatchObject({ outcome: 'new', passes: 1, movedFrom: null });
    expect(Object.keys(far.spans)).toHaveLength(2);

    const near = credit(start.spans, { from: 0, to: 1, toBeat: 2 }, 1, NOW, new Set([start.key]));
    expect(near).toMatchObject({ outcome: 'new', passes: 1, movedFrom: null });
    expect(Object.keys(near.spans)).toHaveLength(2);
  });

  it('moves the closest of two ribbons that are both near', () => {
    const exact = spanFor({ from: 0, to: 1 }, 4, NOW);
    const off = spanFor({ from: 0, to: 1, toBeat: 2 }, 9, NOW);
    const result = credit(
      spansOf([exact, off]),
      { from: 0, to: 1, fromBeat: 1, toBeat: 2 },
      1,
      NOW,
    );
    expect(result).toMatchObject({ outcome: 'moved', movedFrom: off[0], passes: 10 });
    expect(Object.keys(result.spans).sort()).toEqual([exact[0], result.key].sort());
  });

  it('prunes the oldest unpinned ribbon past the cap and never a hard bit', () => {
    const many = Object.fromEntries(
      Array.from({ length: LOOPED_MAX_SPANS + 1 }, (_, i): [string, LoopedSpan] => [
        `${String(i)}.0-${String(i)}.0x1`,
        {
          range: { from: i, to: i, bars: 1 },
          passes: 1,
          top: 0.5,
          last: 1000 + i,
          day: '2026-12-08',
          dayPasses: 1,
        },
      ]),
    );
    const pinned = new Set(['0.0-0.0x1']);
    const result = pruneSpans(many, pinned);
    expect(result.dropped).toEqual(['1.0-1.0x1']);
    expect(Object.keys(result.spans)).toHaveLength(LOOPED_MAX_SPANS);
    expect(result.spans['0.0-0.0x1']).toBeDefined();
    expect(pruneSpans(result.spans, pinned).dropped).toEqual([]);
  });
});

describe('how a ribbon looks', () => {
  it('darkens in four steps by count', () => {
    expect([1, 4, 5, 14, 15, 39, 40, 5000].map(ribbonLevel)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('is solid for 14 days, hollow to 45, then gone, and a hard bit never retires', () => {
    const last = NOW;
    expect(ribbonStateOf({ last }, NOW + 14 * DAY, false)).toBe('solid');
    expect(ribbonStateOf({ last }, NOW + 15 * DAY, false)).toBe('hollow');
    expect(ribbonStateOf({ last }, NOW + 45 * DAY, false)).toBe('hollow');
    expect(ribbonStateOf({ last }, NOW + 46 * DAY, false)).toBeNull();
    expect(ribbonStateOf({ last }, NOW + 400 * DAY, true)).toBe('solid');
  });

  it('puts a mid-bar span at its beat positions and never narrower than the minimum', () => {
    const [x0, x1] = ribbonX(bars, { from: 0, to: 0, fromBeat: 1, toBeat: 2 }, CELL);
    expect(x0).toBeCloseTo(CELL / 3, 6);
    expect(x1).toBeCloseTo((CELL * 2) / 3, 6);
    expect(ribbonX(bars, { from: 1, to: 2 }, CELL)).toEqual([CELL, CELL * 3]);
    const layout = layoutRibbons({
      bars,
      spans: spansOf([spanFor({ from: 0, to: 0, fromBeat: 1, toBeat: 2 }, 2, NOW)]),
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: 3,
    });
    expect(layout.drawn.map((r) => r.x1 - r.x0)).toEqual([RIBBON_MIN_WIDTH, RIBBON_MIN_WIDTH]);
  });

  it('draws a ribbon at every place it comes and reports its count, day count and fastest speed', () => {
    const layout = layoutRibbons({
      bars,
      spans: spansOf([spanFor({ from: 0, to: 0 }, 3, NOW)]),
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout.drawn.map((r) => [r.x0, r.x1, r.lane, r.passes, r.state])).toEqual([
      [0, CELL, 0, 3, 'solid'],
      [CELL * 2, CELL * 3, 0, 3, 'solid'],
    ]);
    expect(layout.drawn[0]?.tooltip).toContain('Looped 3 times, 1 today');
    expect(layout.drawn[0]?.tooltip).toContain('60%');
    expect(layout.drawn.map((r) => r.loop)).toEqual([
      { from: 0, to: 0 },
      { from: 2, to: 2 },
    ]);
  });

  it('marks the ribbon of the active loop, at the place the loop is', () => {
    const layout = layoutRibbons({
      bars,
      spans: spansOf([spanFor({ from: 0, to: 0 }, 3, NOW)]),
      pinned: NONE,
      active: { from: 2, to: 2 },
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout.drawn.map((r) => r.active)).toEqual([false, true]);
  });

  it('leaves out retired ribbons and ones that are not on this score, and says how many', () => {
    const old = spanFor({ from: 0, to: 1 }, 2, NOW - 60 * DAY);
    const elsewhere: [string, LoopedSpan] = [
      '40.0-41.0x2',
      {
        range: { from: 40, to: 41, bars: 2 },
        passes: 2,
        top: 0.5,
        last: NOW,
        day: dayOf(NOW),
        dayPasses: 1,
      },
    ];
    const kept = spanFor({ from: 1, to: 1 }, 2, NOW);
    const layout = layoutRibbons({
      bars,
      spans: spansOf([old, elsewhere, kept]),
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout).toMatchObject({ retired: 1, missing: 1, hidden: 0 });
    expect(layout.drawn.map((r) => r.key)).toEqual([kept[0]]);
    const keptPinned = layoutRibbons({
      bars,
      spans: spansOf([old]),
      pinned: new Set([old[0]]),
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(keptPinned.drawn.length).toBeGreaterThan(0);
    expect(keptPinned.drawn[0]?.pinned).toBe(true);
  });

  it('shows a hollow ribbon between 14 and 45 days', () => {
    const layout = layoutRibbons({
      bars,
      spans: spansOf([spanFor({ from: 0, to: 1 }, 2, NOW - 20 * DAY)]),
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout.drawn.map((r) => r.state)).toEqual(['hollow']);
  });
});

describe('packing ribbons into lanes', () => {
  const four = {
    whole: spanFor({ from: 0, to: 3 }, 2, NOW - 3000),
    wide: spanFor({ from: 0, to: 2 }, 2, NOW - 2000),
    right: spanFor({ from: 1, to: 3 }, 2, NOW - 1000),
    left: spanFor({ from: 0, to: 1 }, 2, NOW - 4000),
  };
  const all = spansOf(Object.values(four));

  it('gives the lanes to the active loop first, then hard bits, and hides the rest, counting them', () => {
    expect(RIBBON_LANES).toBe(2);
    const layout = layoutRibbons({
      bars,
      spans: all,
      pinned: new Set([four.wide[0]]),
      active: { from: 0, to: 3 },
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout.drawn.map((r) => [r.key, r.lane])).toEqual([
      [four.whole[0], 0],
      [four.wide[0], 1],
    ]);
    expect(layout.hidden).toBe(2);
  });

  it('otherwise favours the most recently looped, and the same input always packs the same way', () => {
    const input = {
      bars,
      spans: all,
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    };
    const layout = layoutRibbons(input);
    expect(layout.drawn.map((r) => r.key)).toEqual([four.right[0], four.wide[0]]);
    expect(layout.hidden).toBe(2);
    expect(layoutRibbons(input)).toEqual(layout);
  });

  it('puts ribbons that do not touch in the same lane, counting every place a ribbon comes', () => {
    const a = spanFor({ from: 0, to: 0, toBeat: 1 }, 2, NOW);
    const b = spanFor({ from: 1, to: 1, fromBeat: 1, toBeat: 2 }, 2, NOW - 1);
    const layout = layoutRibbons({
      bars,
      spans: spansOf([a, b]),
      pinned: NONE,
      active: null,
      nowMs: NOW,
      cellWidth: CELL,
    });
    expect(layout.hidden).toBe(0);
    expect(layout.drawn.map((r) => [r.key, r.lane])).toEqual([
      [a[0], 0],
      [a[0], 0],
      [b[0], 0],
    ]);
  });
});

describe('reading the strip', () => {
  const layout = layoutRibbons({
    bars,
    spans: spansOf([spanFor({ from: 0, to: 1 }, 7, NOW)]),
    pinned: NONE,
    active: null,
    nowMs: NOW,
    cellWidth: CELL,
  });

  it('finds the ribbon under a point by lane and x, and nothing in the gaps', () => {
    expect(ribbonLaneAt(RIBBON_ROW_PAD - 1)).toBeNull();
    expect(ribbonLaneAt(RIBBON_ROW_PAD)).toBe(0);
    expect(ribbonLaneAt(RIBBON_ROW_PAD + RIBBON_LANE_HEIGHT)).toBe(1);
    expect(ribbonLaneAt(RIBBON_ROW_PAD + RIBBON_LANES * RIBBON_LANE_HEIGHT)).toBeNull();
    expect(ribbonAt(layout.drawn, 10, RIBBON_ROW_PAD + 3)?.passes).toBe(7);
    expect(ribbonAt(layout.drawn, 10, RIBBON_ROW_PAD + RIBBON_LANE_HEIGHT + 3)).toBeNull();
    expect(ribbonAt(layout.drawn, CELL * 2 + 5, RIBBON_ROW_PAD + 3)).toBeNull();
  });

  it('reports what is drawn as text for the tests, and nothing when ribbons are off', () => {
    expect(ribbonsText(layout)).toBe(`${rangeKey(bars, { from: 0, to: 1 })}:0:0.0:44.0:7:solid`);
    expect(ribbonsText(null)).toBe('');
    expect(ribbonsText({ drawn: [], hidden: 0, retired: 0, missing: 0 })).toBe('');
  });
});
