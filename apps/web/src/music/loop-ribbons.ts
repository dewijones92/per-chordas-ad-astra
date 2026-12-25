import {
  LOOPED_MAX_COUNT,
  LOOPED_MAX_SPANS,
  PLAY_ALONG_MAX_SPEED,
  loopedKey,
  speedPercent,
  type LoopRange,
  type LoopedRange,
  type LoopedSpan,
  type LoopedSpans,
} from '@pcaa/shared';
import { ago } from '../library/sort.ts';
import { tips } from '../strings.ts';
import { beatsIn, sameLoop } from './loop-range.ts';
import type { PerfBar } from './performance.ts';

export const RIBBON_FRESH_DAYS = 14;
export const RIBBON_HIDE_DAYS = 45;
export const RIBBON_NEAR_BEATS = 1;
export const RIBBON_LANES = 2;
export const RIBBON_LANE_HEIGHT = 11;
export const RIBBON_ROW_PAD = 2;
export const RIBBON_ROW_HEIGHT = RIBBON_ROW_PAD + RIBBON_LANES * RIBBON_LANE_HEIGHT;
export const RIBBON_MIN_WIDTH = 6;
export const RIBBON_GAP = 1;
const DAY_MS = 86_400_000;

export type RibbonLevel = 1 | 2 | 3 | 4;
export type RibbonState = 'solid' | 'hollow';

export const RIBBON_FILL: Record<RibbonLevel, string> = {
  1: '#dcebff',
  2: '#8bbdff',
  3: '#3a8dff',
  4: '#1f62c4',
};

export const RIBBON_EDGE: Record<RibbonLevel, string> = {
  1: '#8fb8ee',
  2: '#5f9ff0',
  3: '#3a8dff',
  4: '#1f62c4',
};

export function ribbonLevel(passes: number): RibbonLevel {
  if (passes >= 40) return 4;
  if (passes >= 15) return 3;
  return passes >= 5 ? 2 : 1;
}

export function dayOf(nowMs: number): string {
  const date = new Date(nowMs);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

export function ribbonAge(span: Pick<LoopedSpan, 'last'>, nowMs: number): number {
  return Math.max(0, nowMs - span.last) / DAY_MS;
}

export function ribbonStateOf(
  span: Pick<LoopedSpan, 'last'>,
  nowMs: number,
  pinned: boolean,
): RibbonState | null {
  if (pinned) return 'solid';
  const days = ribbonAge(span, nowMs);
  if (days <= RIBBON_FRESH_DAYS) return 'solid';
  return days <= RIBBON_HIDE_DAYS ? 'hollow' : null;
}

export function passesToday(span: Pick<LoopedSpan, 'day' | 'dayPasses'>, nowMs: number): number {
  return span.day === dayOf(nowMs) ? span.dayPasses : 0;
}

export function writtenRange(bars: readonly PerfBar[], loop: LoopRange): LoopedRange | null {
  const first = bars[loop.from];
  const last = bars[loop.to];
  if (!first || !last || loop.to < loop.from) return null;
  const range: LoopedRange = {
    from: first.measure,
    to: last.measure,
    bars: loop.to - loop.from + 1,
  };
  if (loop.fromBeat !== undefined && loop.fromBeat > 0) range.fromBeat = loop.fromBeat;
  if (loop.toBeat !== undefined && loop.toBeat < beatsIn(last)) range.toBeat = loop.toBeat;
  return range;
}

export function rangeKey(bars: readonly PerfBar[], loop: LoopRange): string | null {
  const range = writtenRange(bars, loop);
  return range ? loopedKey(range) : null;
}

export function occurrencesOf(bars: readonly PerfBar[], range: LoopedRange): LoopRange[] {
  const found: LoopRange[] = [];
  bars.forEach((first, from) => {
    if (first.measure !== range.from) return;
    const to = from + range.bars - 1;
    const last = bars[to];
    if (last?.measure !== range.to) return;
    const fromBeat = range.fromBeat ?? 0;
    const toBeat = range.toBeat ?? beatsIn(last);
    if (fromBeat >= beatsIn(first) || toBeat > beatsIn(last)) return;
    if (from === to && toBeat <= fromBeat) return;
    const loop: LoopRange = { from, to };
    if (range.fromBeat !== undefined) loop.fromBeat = range.fromBeat;
    if (range.toBeat !== undefined) loop.toBeat = range.toBeat;
    found.push(loop);
  });
  return found;
}

function beatsBefore(bars: readonly PerfBar[]): number[] {
  let total = 0;
  return bars.map((bar) => {
    const before = total;
    total += beatsIn(bar);
    return before;
  });
}

function startBeat(before: readonly number[], loop: LoopRange): number {
  return (before[loop.from] ?? 0) + (loop.fromBeat ?? 0);
}

function endBeat(before: readonly number[], bars: readonly PerfBar[], loop: LoopRange): number {
  const last = bars[loop.to];
  return (before[loop.to] ?? 0) + (loop.toBeat ?? (last ? beatsIn(last) : 1));
}

function nearestKey(
  spans: LoopedSpans,
  bars: readonly PerfBar[],
  loop: LoopRange,
  pinned: ReadonlySet<string>,
): string | null {
  const before = beatsBefore(bars);
  const start = startBeat(before, loop);
  const end = endBeat(before, bars, loop);
  let best: { key: string; distance: number } | null = null;
  for (const [key, span] of Object.entries(spans)) {
    if (pinned.has(key)) continue;
    for (const other of occurrencesOf(bars, span.range)) {
      const apart = Math.abs(startBeat(before, other) - start);
      const across = Math.abs(endBeat(before, bars, other) - end);
      if (apart > RIBBON_NEAR_BEATS || across > RIBBON_NEAR_BEATS) continue;
      const distance = apart + across;
      if (
        best === null ||
        distance < best.distance ||
        (distance === best.distance && key < best.key)
      )
        best = { key, distance };
    }
  }
  return best?.key ?? null;
}

export function pruneSpans(
  spans: LoopedSpans,
  pinned: ReadonlySet<string>,
  max: number = LOOPED_MAX_SPANS,
): { spans: LoopedSpans; dropped: string[] } {
  const keys = Object.keys(spans);
  if (keys.length <= max) return { spans, dropped: [] };
  const lastOf = (key: string): number => spans[key]?.last ?? 0;
  const order = [...keys].sort(
    (a, b) =>
      Number(pinned.has(a)) - Number(pinned.has(b)) ||
      lastOf(a) - lastOf(b) ||
      (a < b ? -1 : a > b ? 1 : 0),
  );
  const dropped = order.slice(0, keys.length - max);
  return { spans: without(spans, dropped), dropped };
}

function without(spans: LoopedSpans, keys: readonly string[]): LoopedSpans {
  return Object.fromEntries(Object.entries(spans).filter(([key]) => !keys.includes(key)));
}

export type CreditOutcome = 'new' | 'counted' | 'moved';

export interface Credit {
  spans: LoopedSpans;
  key: string;
  outcome: CreditOutcome;
  passes: number;
  movedFrom: string | null;
  dropped: string[];
}

export function creditSpan(
  spans: LoopedSpans,
  bars: readonly PerfBar[],
  loop: LoopRange,
  speed: number,
  nowMs: number,
  pinned: ReadonlySet<string>,
): Credit | null {
  const range = writtenRange(bars, loop);
  if (!range) return null;
  const key = loopedKey(range);
  const day = dayOf(nowMs);
  const movedFrom = spans[key] === undefined ? nearestKey(spans, bars, loop, pinned) : null;
  const old = spans[key] ?? (movedFrom === null ? undefined : spans[movedFrom]);
  const next: LoopedSpan = {
    range,
    passes: Math.min(LOOPED_MAX_COUNT, (old?.passes ?? 0) + 1),
    top: Math.min(PLAY_ALONG_MAX_SPEED, Math.max(old?.top ?? 0, speed)),
    last: nowMs,
    day,
    dayPasses: old?.day === day ? Math.min(LOOPED_MAX_COUNT, old.dayPasses + 1) : 1,
  };
  const updated: LoopedSpans = {
    ...(movedFrom === null ? spans : without(spans, [movedFrom])),
    [key]: next,
  };
  const pruned = pruneSpans(updated, pinned);
  const outcome: CreditOutcome =
    movedFrom !== null ? 'moved' : spans[key] === undefined ? 'new' : 'counted';
  return {
    spans: pruned.spans,
    key,
    outcome,
    passes: next.passes,
    movedFrom,
    dropped: pruned.dropped,
  };
}

export interface DrawnRibbon {
  key: string;
  lane: number;
  x0: number;
  x1: number;
  passes: number;
  level: RibbonLevel;
  state: RibbonState;
  pinned: boolean;
  active: boolean;
  loop: LoopRange;
  readonly tooltip: string;
}

export interface RibbonLayout {
  drawn: DrawnRibbon[];
  hidden: number;
  retired: number;
  missing: number;
}

export interface LayoutInput {
  bars: readonly PerfBar[];
  spans: LoopedSpans;
  pinned: ReadonlySet<string>;
  active: LoopRange | null;
  nowMs: number;
  cellWidth: number;
}

interface Candidate {
  key: string;
  span: LoopedSpan;
  state: RibbonState;
  pinned: boolean;
  isActive: boolean;
  occurrences: LoopRange[];
}

function priority(a: Candidate, b: Candidate): number {
  return (
    Number(b.isActive) - Number(a.isActive) ||
    Number(b.pinned) - Number(a.pinned) ||
    b.span.last - a.span.last ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}

export function ribbonX(
  bars: readonly PerfBar[],
  loop: LoopRange,
  cellWidth: number,
): [number, number] {
  const first = bars[loop.from];
  const last = bars[loop.to];
  const start = loop.from + (loop.fromBeat ?? 0) / (first ? beatsIn(first) : 1);
  const lastBeats = last ? beatsIn(last) : 1;
  const end = loop.to + (loop.toBeat ?? lastBeats) / lastBeats;
  return [start * cellWidth, end * cellWidth];
}

export function layoutRibbons(input: LayoutInput): RibbonLayout {
  const { bars, spans, pinned, active, nowMs, cellWidth } = input;
  const activeKey = active ? rangeKey(bars, active) : null;
  const candidates: Candidate[] = [];
  let retired = 0;
  let missing = 0;
  for (const [key, span] of Object.entries(spans)) {
    const isPinned = pinned.has(key);
    const state = ribbonStateOf(span, nowMs, isPinned);
    if (state === null) {
      retired += 1;
      continue;
    }
    const occurrences = occurrencesOf(bars, span.range);
    if (occurrences.length === 0) {
      missing += 1;
      continue;
    }
    candidates.push({
      key,
      span,
      state,
      pinned: isPinned,
      isActive: key === activeKey,
      occurrences,
    });
  }
  candidates.sort(priority);
  const taken: [number, number][][] = Array.from({ length: RIBBON_LANES }, () => []);
  const drawn: DrawnRibbon[] = [];
  let hidden = 0;
  for (const candidate of candidates) {
    const extents = candidate.occurrences.map((loop): [number, number] => {
      const [x0, x1] = ribbonX(bars, loop, cellWidth);
      return [x0, Math.max(x0 + RIBBON_MIN_WIDTH, x1)];
    });
    const lane = taken.findIndex((used) =>
      extents.every(([a0, a1]) =>
        used.every(([b0, b1]) => a0 >= b1 + RIBBON_GAP || b0 >= a1 + RIBBON_GAP),
      ),
    );
    if (lane < 0) {
      hidden += 1;
      continue;
    }
    taken[lane]?.push(...extents);
    candidate.occurrences.forEach((loop, i) => {
      const [x0, x1] = extents[i] ?? [0, 0];
      drawn.push({
        key: candidate.key,
        lane,
        x0,
        x1,
        passes: candidate.span.passes,
        level: ribbonLevel(candidate.span.passes),
        state: candidate.state,
        pinned: candidate.pinned,
        active: active !== null && sameLoop(active, loop),
        loop,
        get tooltip() {
          return tips.playAlong.ribbon(
            candidate.span.passes,
            passesToday(candidate.span, nowMs),
            ago(candidate.span.last, nowMs),
            speedPercent(candidate.span.top),
          );
        },
      });
    });
  }
  return { drawn, hidden, retired, missing };
}

export function ribbonLaneAt(offsetY: number): number | null {
  const inRow = offsetY - RIBBON_ROW_PAD;
  if (inRow < 0 || inRow >= RIBBON_LANES * RIBBON_LANE_HEIGHT) return null;
  return Math.floor(inRow / RIBBON_LANE_HEIGHT);
}

export function ribbonAt(
  drawn: readonly DrawnRibbon[],
  x: number,
  offsetY: number,
): DrawnRibbon | null {
  const lane = ribbonLaneAt(offsetY);
  if (lane === null) return null;
  return drawn.find((r) => r.lane === lane && x >= r.x0 && x <= r.x1) ?? null;
}

export function ribbonsText(layout: RibbonLayout | null): string {
  if (!layout) return '';
  return layout.drawn
    .map(
      (r) =>
        `${r.key}:${String(r.lane)}:${r.x0.toFixed(1)}:${r.x1.toFixed(1)}:${String(r.passes)}:${r.state}`,
    )
    .join(' ');
}
