import type { GrowBy, GrowDir, LoopRange } from '@pcaa/shared';
import {
  beatsIn,
  loopBetween,
  loopEndPoint,
  loopStartPoint,
  sameLoop,
  wholeBars,
  type BeatPoint,
} from './loop-range.ts';
import type { Performance } from './performance.ts';

export interface GrowWrap {
  from: LoopRange;
  to: LoopRange;
  grew: boolean;
  whole: boolean;
}

const before = (a: BeatPoint, b: BeatPoint): number => a.bar - b.bar || a.beat - b.beat;
const earlier = (a: BeatPoint, b: BeatPoint): BeatPoint => (before(a, b) <= 0 ? a : b);
const later = (a: BeatPoint, b: BeatPoint): BeatPoint => (before(a, b) >= 0 ? a : b);

function lastBeat(perf: Performance, bar: number): number {
  const found = perf.bars[bar];
  return found ? beatsIn(found) - 1 : 0;
}

function normalised(perf: Performance, range: LoopRange): LoopRange {
  return loopBetween(perf, loopStartPoint(range), loopEndPoint(perf, range));
}

function forwardFrom(perf: Performance, end: BeatPoint, by: GrowBy): BeatPoint {
  const atBarEnd = end.beat >= lastBeat(perf, end.bar);
  if (by === 'beat')
    return atBarEnd ? { bar: end.bar + 1, beat: 0 } : { bar: end.bar, beat: end.beat + 1 };
  const bar = atBarEnd ? end.bar + 1 : end.bar;
  return { bar, beat: lastBeat(perf, bar) };
}

function backwardFrom(perf: Performance, start: BeatPoint, by: GrowBy): BeatPoint {
  if (by === 'beat')
    return start.beat > 0
      ? { bar: start.bar, beat: start.beat - 1 }
      : { bar: start.bar - 1, beat: lastBeat(perf, start.bar - 1) };
  return start.beat > 0 ? { bar: start.bar, beat: 0 } : { bar: start.bar - 1, beat: 0 };
}

export function isWhole(span: LoopRange, goal: LoopRange, perf: Performance): boolean {
  return sameLoop(normalised(perf, span), normalised(perf, goal));
}

export interface GrowProgress {
  unit: GrowBy;
  done: number;
  total: number;
}

function beatsBetween(perf: Performance, range: LoopRange): number {
  const start = loopStartPoint(range);
  const end = loopEndPoint(perf, range);
  let total = 0;
  for (let bar = start.bar; bar <= end.bar; bar += 1) {
    const found = perf.bars[bar];
    if (!found) continue;
    const first = bar === start.bar ? start.beat : 0;
    const last = bar === end.bar ? end.beat : beatsIn(found) - 1;
    total += Math.max(0, last - first + 1);
  }
  return total;
}

export function growProgress(
  span: LoopRange,
  goal: LoopRange,
  by: GrowBy,
  perf: Performance,
): GrowProgress {
  if (by === 'bar' && wholeBars(goal))
    return { unit: 'bar', done: span.to - span.from + 1, total: goal.to - goal.from + 1 };
  return { unit: 'beat', done: beatsBetween(perf, span), total: beatsBetween(perf, goal) };
}

export function firstSpan(goal: LoopRange, by: GrowBy, dir: GrowDir, perf: Performance): LoopRange {
  const start = loopStartPoint(goal);
  const end = loopEndPoint(perf, goal);
  if (dir === 'forward') {
    const stop = by === 'beat' ? start : { bar: start.bar, beat: lastBeat(perf, start.bar) };
    return loopBetween(perf, start, earlier(stop, end));
  }
  const from = by === 'beat' ? end : { bar: end.bar, beat: 0 };
  return loopBetween(perf, later(from, start), end);
}

export function grown(
  span: LoopRange,
  goal: LoopRange,
  by: GrowBy,
  dir: GrowDir,
  perf: Performance,
): LoopRange {
  if (isWhole(span, goal, perf)) return normalised(perf, goal);
  const start = loopStartPoint(span);
  const end = loopEndPoint(perf, span);
  if (dir === 'forward')
    return loopBetween(perf, start, earlier(forwardFrom(perf, end, by), loopEndPoint(perf, goal)));
  return loopBetween(perf, later(backwardFrom(perf, start, by), loopStartPoint(goal)), end);
}

export interface GrowSnapshot {
  version: number;
  span: LoopRange | null;
  goalKey: string | null;
  settingsKey: string | null;
}

export function spanIn(
  snapshot: GrowSnapshot,
  goal: LoopRange,
  by: GrowBy,
  dir: GrowDir,
  perf: Performance,
): LoopRange {
  if (
    snapshot.span !== null &&
    snapshot.goalKey === growKey(goal, perf) &&
    snapshot.settingsKey === `${by}:${dir}`
  )
    return snapshot.span;
  return firstSpan(goal, by, dir, perf);
}

function growKey(goal: LoopRange, perf: Performance): string {
  const range = normalised(perf, goal);
  return `${String(range.from)}.${String(range.fromBeat ?? 0)}-${String(range.to)}.${String(range.toBeat ?? 0)}`;
}

export class GrowLoop {
  private goalKey: string | null = null;
  private settingsKey: string | null = null;
  private current: LoopRange | null = null;
  private cleared: string | null = null;
  private version = 0;
  private snapshot: GrowSnapshot = { version: 0, span: null, goalKey: null, settingsKey: null };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getVersion = (): number => this.version;

  readonly getSnapshot = (): GrowSnapshot => this.snapshot;

  private changed(): void {
    this.version += 1;
    this.snapshot = {
      version: this.version,
      span: this.current,
      goalKey: this.goalKey,
      settingsKey: this.settingsKey,
    };
    for (const listener of this.listeners) listener();
  }

  get span(): LoopRange | null {
    return this.current;
  }

  begin(goal: LoopRange, by: GrowBy, dir: GrowDir, perf: Performance): LoopRange {
    const goalKey = growKey(goal, perf);
    const settingsKey = `${by}:${dir}`;
    if (this.current !== null && this.goalKey === goalKey && this.settingsKey === settingsKey)
      return this.current;
    const why =
      this.current === null
        ? (this.cleared ?? 'grow turned on')
        : this.goalKey === goalKey
          ? 'grow settings changed'
          : 'loop changed';
    this.goalKey = goalKey;
    this.settingsKey = settingsKey;
    this.cleared = null;
    this.current = firstSpan(goal, by, dir, perf);
    console.info('dewidebug grow reset', { why, goal, span: this.current });
    this.changed();
    return this.current;
  }

  reset(why: string): boolean {
    if (this.current === null) return false;
    this.current = null;
    this.cleared = why;
    this.changed();
    return true;
  }

  stop(why: string): void {
    if (this.current === null) {
      this.cleared = null;
      return;
    }
    console.info('dewidebug grow stopped', { why, span: this.current });
    this.current = null;
    this.cleared = null;
    this.changed();
  }

  advance(clean: boolean, goal: LoopRange, by: GrowBy, dir: GrowDir, perf: Performance): GrowWrap {
    const from = this.begin(goal, by, dir, perf);
    const to = clean ? grown(from, goal, by, dir, perf) : from;
    const grew = !sameLoop(from, to);
    const whole = isWhole(to, goal, perf);
    if (grew) {
      this.current = to;
      this.changed();
      if (whole) console.info('dewidebug grow whole', { goal, span: to });
    }
    return { from, to, grew, whole };
  }
}
