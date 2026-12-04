import { rhythmTargets, SEEK_SLACK, type RhythmTarget } from './rhythm-session.ts';
import { LEFT_OUT } from './hands.ts';
import {
  passAccuracy,
  WHOLE_PASS_EPSILON,
  type Judgement,
  type PassCheck,
  type PassEnd,
  type PassRecord,
} from './pass-record.ts';
import type { PerfNote } from './performance.ts';
import type { HandSide } from './suggest-fingering.ts';

export const CHORD_WINDOW_MS = 300;
export const EARLY_SECONDS = 0.3;
export const REVEAL_AFTER_MS = 4000;

export type WaitTarget = RhythmTarget;

export interface WaitStats {
  targets: number;
  notes: number;
  right: number;
  wrong: number;
  waitedMs: number;
  recalled: number;
  memoryTargets: number;
}

export interface WaitView {
  stats: WaitStats;
  waiting: boolean;
  expected: number[];
  finished: boolean;
  concealFrom: number | null;
  revealed: boolean;
}

export type RevealWhy = 'wrong' | 'waited';

export type WaitNeed = 'all' | 'any';

export type PressOutcome =
  | { kind: 'ignored'; why: 'nothing-to-play' | 'too-early' }
  | { kind: 'correct'; done: boolean }
  | { kind: 'wrong' };

export function playerLanes(
  lanes: readonly number[],
  hidden: readonly number[],
  muted: readonly number[],
): Set<number> {
  const shown = lanes.filter((l) => l !== LEFT_OUT && !hidden.includes(l));
  const chosen = shown.filter((l) => muted.includes(l));
  return new Set(chosen.length > 0 ? chosen : shown);
}

export function waitTargets(
  notes: readonly PerfNote[],
  mine: (note: PerfNote) => boolean,
  transpose: number,
): WaitTarget[] {
  return rhythmTargets(notes, mine, transpose);
}

export function concealedFrom(
  from: number | null,
  mine: (note: PerfNote) => boolean,
): ((note: PerfNote) => boolean) | null {
  if (from === null) return null;
  return (note) => note.start >= from && mine(note);
}

export function playerSides(
  notes: readonly PerfNote[],
  mine: (note: PerfNote) => boolean,
  sideOf: (note: PerfNote) => HandSide,
): Set<HandSide> {
  const sides = new Set<HandSide>();
  for (const n of notes) if (mine(n)) sides.add(sideOf(n));
  return sides;
}

const noStats = (): WaitStats => ({
  targets: 0,
  notes: 0,
  right: 0,
  wrong: 0,
  waitedMs: 0,
  recalled: 0,
  memoryTargets: 0,
});

export class WaitSession {
  private targets: readonly WaitTarget[] = [];
  private cursor = 0;
  private pressed = new Map<number, number>();
  private readonly down = new Set<number>();
  private clean = true;
  private arrivedAt: number | null = null;
  private totals = noStats();
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private judgements: Judgement[] = [];
  private passFrom = 0;
  private passIndex = 0;
  private targetWrongs = 0;
  private targetWaitedMs = 0;
  private memory = false;
  private revealedTarget = false;
  private need: WaitNeed = 'all';
  finished = false;
  onPass: ((pass: PassRecord) => void) | null = null;

  constructor(
    private readonly clock: () => number = () => performance.now(),
    private readonly speed: () => number = () => 1,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getVersion = (): number => this.version;

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }

  view(_version?: number, _tick?: number): WaitView {
    const now = this.clock();
    const revealed = this.isRevealed(now);
    return {
      stats: this.snapshot(now),
      waiting: this.waiting,
      expected: this.memory && !revealed ? [] : this.remaining(),
      finished: this.finished,
      concealFrom: this.concealFrom(revealed),
      revealed,
    };
  }

  setMemory(on: boolean): void {
    if (this.memory === on) return;
    this.memory = on;
    this.revealedTarget = false;
    console.info('dewidebug from memory', { on });
    this.changed();
  }

  setNeed(need: WaitNeed): void {
    if (this.need === need) return;
    this.need = need;
    console.info('dewidebug wait-for-me need', { need });
    this.changed();
  }

  wanted(): readonly number[] {
    return this.targets[this.cursor]?.pitches ?? [];
  }

  checkReveal(now: number): void {
    if (this.heldMs(now) < REVEAL_AFTER_MS || !this.latchReveal(now, 'waited')) return;
    this.changed();
  }

  private latchReveal(now: number, why: RevealWhy): boolean {
    if (!this.memory || this.revealedTarget || !this.targets[this.cursor]) return false;
    this.revealedTarget = true;
    console.info('dewidebug from memory reveal', {
      at: this.limit(),
      why,
      heldMs: Math.round(this.heldMs(now)),
    });
    return true;
  }

  private heldMs(now: number): number {
    const extra = this.arrivedAt === null ? 0 : Math.max(0, now - this.arrivedAt);
    return this.targetWaitedMs + extra;
  }

  private isRevealed(now: number): boolean {
    if (!this.memory || !this.targets[this.cursor]) return false;
    return this.revealedTarget || this.heldMs(now) >= REVEAL_AFTER_MS;
  }

  private concealFrom(revealed: boolean): number | null {
    if (!this.memory) return null;
    return this.targets[this.cursor + (revealed ? 1 : 0)]?.at ?? null;
  }

  get waiting(): boolean {
    return this.arrivedAt !== null;
  }

  limit(): number | null {
    return this.targets[this.cursor]?.at ?? null;
  }

  remaining(): number[] {
    const target = this.targets[this.cursor];
    if (!target || !this.waiting) return [];
    return target.pitches.filter((p) => !this.pressed.has(p));
  }

  setTargets(targets: readonly WaitTarget[], song: number, now: number): void {
    this.targets = targets;
    this.jumpTo(song, now);
    console.info('dewidebug wait-for-me targets', { count: targets.length, from: song });
    this.changed();
  }

  jumpTo(song: number, now: number): void {
    if (this.judgements.length > 0) this.closePass('jump', this.lastJudgedAt());
    this.suspend(now);
    this.passFrom = song;
    this.targetWrongs = 0;
    this.targetWaitedMs = 0;
    this.revealedTarget = false;
    const index = this.targets.findIndex((t) => t.at >= song - SEEK_SLACK);
    this.cursor = index < 0 ? this.targets.length : index;
    this.pressed.clear();
    this.clean = true;
    console.info('dewidebug wait-for-me cursor', {
      song,
      cursor: this.cursor,
      next: this.limit(),
    });
    this.changed();
  }

  arrive(now: number): void {
    if (this.waiting || !this.targets[this.cursor]) return;
    this.arrivedAt = now;
    console.info('dewidebug wait-for-me waiting', {
      at: this.limit(),
      needs: this.targets[this.cursor]?.pitches,
    });
    this.changed();
  }

  suspend(now: number): void {
    if (this.arrivedAt === null) return;
    const waited = Math.max(0, now - this.arrivedAt);
    this.totals.waitedMs += waited;
    this.targetWaitedMs += waited;
    this.arrivedAt = null;
    this.changed();
  }

  wrap(
    loop: { start: number; end: number },
    now: number,
    next: { start: number; end: number } = loop,
  ): void {
    this.suspend(now);
    this.closePass('wrap', loop.end);
    this.jumpTo(next.start, now);
  }

  check(loop: { start: number; end: number }): PassCheck {
    const inSpan = this.targets.filter(
      (t) => t.at >= loop.start - SEEK_SLACK && t.at < loop.end,
    ).length;
    if (inSpan === 0) return { clean: false, whole: false, judged: 0, accuracy: 0, empty: true };
    const whole = Math.abs(this.passFrom - loop.start) < WHOLE_PASS_EPSILON;
    const judged = this.judgements.length;
    const right = this.judgements.filter((j) => j.wrongs === 0 && j.revealed !== true).length;
    return {
      clean: whole && judged > 0 && right === judged && this.targetWrongs === 0,
      whole,
      judged,
      accuracy: judged === 0 ? 0 : right / judged,
      empty: false,
    };
  }

  private lastJudgedAt(): number {
    return this.judgements.at(-1)?.at ?? this.passFrom;
  }

  private closePass(ended: PassEnd, to: number): void {
    const pass: PassRecord = {
      index: this.passIndex,
      from: this.passFrom,
      to,
      speed: this.speed(),
      ended,
      judgements: this.judgements,
    };
    this.judgements = [];
    this.passIndex += 1;
    console.info('dewidebug pass settled', {
      index: pass.index,
      accuracy: passAccuracy(pass),
      ended,
      judged: pass.judgements.length,
    });
    this.onPass?.(pass);
  }

  release(pitch: number): void {
    this.down.delete(pitch);
  }

  press(pitch: number, now: number, position: number): PressOutcome {
    this.down.add(pitch);
    const target = this.targets[this.cursor];
    if (!target) return { kind: 'ignored', why: 'nothing-to-play' };
    if (!this.waiting && target.at - position > EARLY_SECONDS) {
      console.info('dewidebug wait-for-me press ignored: too early', {
        pitch,
        target: target.at,
        position,
      });
      return { kind: 'ignored', why: 'too-early' };
    }
    for (const [p, at] of this.pressed)
      if (now - at > CHORD_WINDOW_MS && !this.down.has(p)) this.pressed.delete(p);
    if (!target.pitches.includes(pitch)) {
      this.totals.wrong += 1;
      this.targetWrongs += 1;
      this.clean = false;
      this.latchReveal(now, 'wrong');
      console.info('dewidebug wait-for-me wrong note', {
        pitch,
        needs: target.pitches,
        at: target.at,
        wrong: this.totals.wrong,
      });
      this.changed();
      return { kind: 'wrong' };
    }
    this.pressed.set(pitch, now);
    const done = this.need === 'any' || target.pitches.every((p) => this.pressed.has(p));
    if (done) this.complete(target, now);
    this.changed();
    return { kind: 'correct', done };
  }

  reset(): void {
    this.totals = noStats();
    this.pressed.clear();
    this.down.clear();
    this.clean = true;
    this.arrivedAt = null;
    this.finished = false;
    this.judgements = [];
    this.passIndex = 0;
    this.targetWrongs = 0;
    this.targetWaitedMs = 0;
    this.revealedTarget = false;
    console.info('dewidebug wait-for-me stats reset');
    this.changed();
  }

  finish(now: number): void {
    this.suspend(now);
    this.closePass('finish', this.lastJudgedAt());
    this.finished = true;
    console.info('dewidebug wait-for-me finished', this.snapshot(now));
    this.changed();
  }

  snapshot(now: number): WaitStats {
    const extra = this.arrivedAt === null ? 0 : Math.max(0, now - this.arrivedAt);
    return { ...this.totals, waitedMs: this.totals.waitedMs + extra };
  }

  private complete(target: WaitTarget, now: number): void {
    if (this.heldMs(now) >= REVEAL_AFTER_MS) this.latchReveal(now, 'waited');
    const revealed = this.memory && this.revealedTarget;
    this.suspend(now);
    this.totals.targets += 1;
    this.totals.notes += target.pitches.length;
    if (this.clean) this.totals.right += target.pitches.length;
    if (this.memory) {
      this.totals.memoryTargets += 1;
      if (this.clean && !revealed) this.totals.recalled += 1;
    }
    this.judgements.push({
      at: target.at,
      note: target.notes[0] ?? null,
      pitch: target.pitches[0] ?? 0,
      grade: 'perfect',
      offsetMs: null,
      wrongs: this.targetWrongs,
      waitedMs: this.targetWaitedMs,
      revealed,
    });
    this.targetWrongs = 0;
    this.targetWaitedMs = 0;
    this.revealedTarget = false;
    console.info('dewidebug wait-for-me target done', {
      at: target.at,
      notes: target.pitches.length,
      firstTime: this.clean,
      ...(this.memory ? { recalled: this.clean && !revealed, revealed } : {}),
    });
    this.cursor += 1;
    this.pressed.clear();
    this.clean = true;
  }
}
