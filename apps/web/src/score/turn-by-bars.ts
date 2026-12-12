import type { Tick } from '../metronome/scheduler.ts';

export type PageBarsMap = Readonly<Record<string, number>>;

export interface PageEnd {
  page: number;
  firstBeat: number;
  lastBeat: number;
}

export type Countdown =
  | { kind: 'idle' }
  | { kind: 'bars'; page: number; bars: number }
  | { kind: 'unset'; page: number };

export interface RunDeps {
  pageBars: PageBarsMap;
  pageCount: number;
  beatsPerBar: number;
  currentPage: () => number | null;
  turn: () => void;
}

export const beatIndex = (bar: number, beat: number, beatsPerBar: number): number =>
  bar * beatsPerBar + beat;

export function pageEnds(
  bars: PageBarsMap,
  startPage: number,
  pageCount: number,
  beatsPerBar: number,
): PageEnd[] {
  const ends: PageEnd[] = [];
  let firstBeat = 0;
  for (let page = startPage; page < pageCount; page += 1) {
    const count = bars[String(page)];
    if (count === undefined) break;
    const lastBeat = firstBeat + count * beatsPerBar - 1;
    ends.push({ page, firstBeat, lastBeat });
    firstBeat = lastBeat + 1;
  }
  return ends;
}

export const turnsDue = (ends: readonly PageEnd[], index: number): number =>
  ends.filter((end) => end.lastBeat <= index).length;

export const barsLeft = (end: PageEnd, index: number, beatsPerBar: number): number =>
  Math.ceil((end.lastBeat + 1 - Math.max(index, end.firstBeat)) / beatsPerBar);

const IDLE: Countdown = { kind: 'idle' };

function sameCountdown(a: Countdown, b: Countdown): boolean {
  switch (a.kind) {
    case 'idle':
      return b.kind === 'idle';
    case 'unset':
      return b.kind === 'unset' && b.page === a.page;
    case 'bars':
      return b.kind === 'bars' && b.page === a.page && b.bars === a.bars;
  }
}

export class TurnByBarsRun {
  private deps: RunDeps | null = null;
  private anchor: { page: number; beat: number } | null = null;
  private turned = 0;
  private snapshot: Countdown = IDLE;
  private readonly listeners = new Set<() => void>();

  configure(deps: RunDeps): void {
    this.deps = deps;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Countdown => this.snapshot;

  observe(tick: Tick | null, running: boolean, enabled: boolean): void {
    const deps = this.deps;
    if (!deps || !enabled || !running) {
      this.reset(deps === null ? 'not set up' : enabled ? 'metronome stopped' : 'switched off');
      return;
    }
    const perBar = Math.max(1, deps.beatsPerBar);
    if (this.anchor === null) {
      const page = deps.currentPage() ?? 1;
      this.anchor = { page, beat: tick === null ? 0 : tick.bar * perBar };
      this.turned = 0;
      console.info('dewidebug turn by bars counting from', {
        page,
        pages: deps.pageCount,
        beatsPerBar: perBar,
        firstSeenBar: tick?.bar ?? null,
        pageBars: deps.pageBars,
      });
    }
    const index =
      tick === null ? 0 : Math.max(0, beatIndex(tick.bar, tick.beat, perBar) - this.anchor.beat);
    const ends = pageEnds(deps.pageBars, this.anchor.page, deps.pageCount, perBar);
    const due = turnsDue(ends, index);
    while (this.turned < due) {
      this.turned += 1;
      console.info('dewidebug turn by bars turning the page', {
        fromPage: this.anchor.page + this.turned - 1,
        beatsIn: index,
        bar: tick?.bar ?? null,
        beat: tick?.beat ?? null,
      });
      deps.turn();
    }
    const next = ends[this.turned];
    const page = this.anchor.page + this.turned;
    this.publish(
      next
        ? { kind: 'bars', page: next.page, bars: barsLeft(next, index, perBar) }
        : page < deps.pageCount
          ? { kind: 'unset', page }
          : IDLE,
    );
  }

  private reset(why: string): void {
    if (this.anchor !== null) {
      console.info('dewidebug turn by bars stopped counting', { why, turned: this.turned });
    }
    this.anchor = null;
    this.turned = 0;
    this.publish(IDLE);
  }

  private publish(next: Countdown): void {
    if (sameCountdown(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}
