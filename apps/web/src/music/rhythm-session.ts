import { onsetGroups } from './hands.ts';
import { passAccuracy, type Judgement, type PassEnd, type PassRecord } from './pass-record.ts';
import type { PerfNote } from './performance.ts';
import type { PassAhead } from './transport.ts';

export const PERFECT_SECONDS = 0.08;
export const GOOD_SECONDS = 0.18;
export const POP_DURATION_MS = 600;
export const WRONG_FLASH_MS = 350;
export const SEEK_SLACK = 1e-3;
const TIMING_EPSILON = 1e-10;
const LOOP_END_SLACK = 1e-9;

export type NoteGrade = 'perfect' | 'early' | 'late' | 'missed';
export type PopGrade = NoteGrade | 'wrong';
export interface HitPop {
  pitch: number;
  grade: PopGrade;
  atMs: number;
}
export interface RhythmTarget {
  at: number;
  pitches: readonly number[];
  notes: readonly PerfNote[];
}
export interface RhythmStats {
  notes: number;
  perfect: number;
  good: number;
  missed: number;
  wrong: number;
  streak: number;
  bestStreak: number;
  accuracy: number;
}
export interface PressResult {
  grade: PopGrade;
  target: RhythmTarget | null;
}
export interface RhythmView {
  stats: RhythmStats;
  noteHits: ReadonlyMap<PerfNote, NoteGrade>;
  finished: boolean;
  lastGrade: PopGrade | null;
}

export function rhythmTargets(
  notes: readonly PerfNote[],
  mine: (note: PerfNote) => boolean,
  transpose: number,
): RhythmTarget[] {
  const targets: RhythmTarget[] = [];
  for (const group of onsetGroups(notes.filter(mine))) {
    const first = group[0];
    if (!first) continue;
    const pitches = [...new Set(group.map((n) => n.pitch + transpose))].sort((a, b) => a - b);
    targets.push({ at: first.start, pitches, notes: group });
  }
  return targets;
}

export function withinEarlyWindow(ahead: PassAhead): boolean {
  return ahead.seconds <= GOOD_SECONDS + TIMING_EPSILON;
}

interface EarlyCredit {
  target: RhythmTarget;
  pitch: number;
  grade: NoteGrade;
  judgement: Judgement;
}

function notesAt(target: RhythmTarget, pitch: number): PerfNote[] {
  const offset = (target.pitches[0] ?? 0) - Math.min(...target.notes.map((n) => n.pitch));
  return target.notes.filter((n) => n.pitch + offset === pitch);
}

const emptyStats = (): RhythmStats => ({
  notes: 0,
  perfect: 0,
  good: 0,
  missed: 0,
  wrong: 0,
  streak: 0,
  bestStreak: 0,
  accuracy: 0,
});

export class RhythmSession {
  private targets: readonly RhythmTarget[] = [];
  private cursor = 0;
  private totals = emptyStats();
  private readonly hits = new Map<PerfNote, NoteGrade>();
  private readonly judged = new Map<RhythmTarget, Set<number>>();
  private pops: HitPop[] = [];
  private finished = false;
  private lastGrade: PopGrade | null = null;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private judgements: Judgement[] = [];
  private timedHits: Judgement[] = [];
  private passFrom = 0;
  private passIndex = 0;
  private lastSpeed = 1;
  private anyPitch = false;
  private anyUsed = false;
  private upcoming: EarlyCredit[] = [];
  private readonly earlyJudged = new Map<RhythmTarget, Set<number>>();
  onPass: ((pass: PassRecord) => void) | null = null;

  get anyKey(): boolean {
    return this.anyPitch;
  }

  setAnyPitch(on: boolean): void {
    if (this.anyPitch === on) return;
    this.anyPitch = on;
    console.info('dewidebug rhythm any key', { on });
  }

  readonly getVersion = (): number => this.version;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  view(_version?: number): RhythmView {
    return {
      stats: { ...this.totals },
      noteHits: this.hits,
      finished: this.finished,
      lastGrade: this.lastGrade,
    };
  }

  timed(_version?: number): readonly Judgement[] {
    return this.timedHits;
  }

  setTargets(targets: readonly RhythmTarget[], song: number): void {
    this.clear();
    this.targets = targets;
    this.jumpTo(song);
  }

  jumpTo(song: number): void {
    if (this.judgements.length > 0) this.closePass('jump', this.lastJudgedAt());
    this.rewindTo(song);
  }

  provisional(to: number): PassRecord {
    return {
      index: this.passIndex,
      from: this.passFrom,
      to,
      speed: this.lastSpeed,
      ended: 'wrap',
      judgements: [...this.judgements],
      anyKey: this.anyPitch || this.anyUsed,
    };
  }

  targetsBetween(from: number, to: number): number {
    return this.targets.filter((t) => t.at >= from - SEEK_SLACK && t.at < to).length;
  }

  private lastJudgedAt(): number {
    return this.judgements.at(-1)?.at ?? this.passFrom;
  }

  private closePass(ended: PassEnd, to: number): void {
    const pass: PassRecord = { ...this.provisional(to), ended };
    this.judgements = [];
    this.anyUsed = false;
    this.passIndex += 1;
    console.info('dewidebug pass settled', {
      index: pass.index,
      accuracy: passAccuracy(pass),
      ended,
      judged: pass.judgements.length,
      anyKey: pass.anyKey,
    });
    this.onPass?.(pass);
  }

  private rewindTo(song: number): void {
    this.passFrom = song;
    const first = this.targets.findIndex((t) => t.at >= song - SEEK_SLACK);
    this.cursor = first < 0 ? this.targets.length : first;
    for (const target of this.targets.slice(this.cursor)) {
      this.judged.delete(target);
      for (const n of target.notes) this.hits.delete(n);
    }
    this.pops = [];
    this.lastGrade = null;
    this.finished = false;
    this.upcoming = [];
    this.earlyJudged.clear();
    console.info('dewidebug rhythm seek', { song, cursor: this.cursor });
    this.changed();
  }

  private adopt(credits: readonly EarlyCredit[], from: number): void {
    const adopted = credits.filter((c) => c.target.at >= from - SEEK_SLACK);
    for (const { target, pitch, grade, judgement } of adopted) {
      const pitches = this.judged.get(target) ?? new Set<number>();
      pitches.add(pitch);
      this.judged.set(target, pitches);
      for (const n of notesAt(target, pitch)) this.hits.set(n, grade);
      this.judgements.push(judgement);
    }
    if (credits.length > 0)
      console.info('dewidebug rhythm early presses adopted by the next pass', {
        from,
        credited: credits.length,
        adopted: adopted.length,
      });
    if (adopted.length > 0) this.changed();
  }

  private record(
    target: RhythmTarget | null,
    pitch: number,
    grade: PopGrade,
    nowMs: number,
    pressed?: { position: number; speed: number },
    deferred = false,
    forBias = true,
  ): void {
    const stats = this.totals;
    const judgement: Judgement = {
      at: target?.at ?? pressed?.position ?? this.passFrom,
      note: target ? (notesAt(target, pitch)[0] ?? null) : null,
      pitch,
      grade,
      offsetMs:
        target && pressed && grade !== 'missed' && grade !== 'wrong'
          ? ((pressed.position - target.at) / pressed.speed) * 1000
          : null,
      wrongs: 0,
      waitedMs: 0,
    };
    if (forBias && judgement.offsetMs !== null) this.timedHits.push(judgement);
    if (deferred && target && (grade === 'perfect' || grade === 'early')) {
      this.upcoming.push({ target, pitch, grade, judgement });
      const taken = this.earlyJudged.get(target) ?? new Set<number>();
      taken.add(pitch);
      this.earlyJudged.set(target, taken);
      stats.notes++;
    } else {
      this.judgements.push(judgement);
      if (target && grade !== 'wrong') {
        const pitches = this.judged.get(target) ?? new Set<number>();
        pitches.add(pitch);
        this.judged.set(target, pitches);
        for (const n of notesAt(target, pitch)) this.hits.set(n, grade);
        stats.notes++;
      }
    }
    if (grade === 'wrong') stats.wrong++;
    else if (grade === 'missed') stats.missed++;
    else if (grade === 'perfect') stats.perfect++;
    else stats.good++;
    stats.streak = grade === 'wrong' || grade === 'missed' ? 0 : stats.streak + 1;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
    stats.accuracy = (stats.perfect + stats.good) / (stats.notes + stats.wrong);
    this.lastGrade = grade;
    this.pops.push({ pitch, grade, atMs: nowMs });
    console.info('dewidebug rhythm grade', { pitch, grade, target: target?.at });
  }

  private missBefore(limit: number, nowMs: number): boolean {
    let changed = false;
    for (let t = this.targets[this.cursor]; t && t.at < limit; t = this.targets[++this.cursor]) {
      for (const pitch of t.pitches) {
        if (this.judged.get(t)?.has(pitch)) continue;
        this.record(t, pitch, 'missed', nowMs);
        changed = true;
      }
    }
    return changed;
  }

  advance(position: number, speed: number, nowMs: number): boolean {
    this.lastSpeed = speed;
    const changed = this.missBefore(position - (GOOD_SECONDS + TIMING_EPSILON) * speed, nowMs);
    if (changed) this.changed();
    return changed;
  }

  passEnded(
    loop: { start: number; end: number },
    nowMs: number,
    next: { start: number; end: number } = loop,
  ): void {
    const missed = this.missBefore(loop.end - LOOP_END_SLACK, nowMs);
    console.info('dewidebug rhythm pass ended', {
      start: loop.start,
      end: loop.end,
      nextStart: next.start,
      missed,
    });
    const carried = this.upcoming;
    this.closePass('wrap', loop.end);
    this.rewindTo(next.start);
    this.adopt(carried, next.start);
  }

  private openPitches(target: RhythmTarget): number[] {
    return target.pitches.filter((p) => !this.judged.get(target)?.has(p));
  }

  private takes(target: RhythmTarget, pitch: number): boolean {
    if (this.anyPitch) return this.openPitches(target).length > 0;
    return target.pitches.includes(pitch) && !this.judged.get(target)?.has(pitch);
  }

  press(pitch: number, position: number, speed: number, nowMs: number): PopGrade {
    return this.judge(pitch, position, speed, nowMs).grade;
  }

  pressAhead(pitch: number, ahead: PassAhead, nowMs: number): PressResult | null {
    if (!withinEarlyWindow(ahead)) return null;
    return this.credit(pitch, ahead, nowMs);
  }

  private takenFor(ahead: PassAhead): ReadonlyMap<RhythmTarget, Set<number>> {
    return ahead.pending ? this.earlyJudged : this.judged;
  }

  private credit(pitch: number, ahead: PassAhead, nowMs: number): PressResult | null {
    const position = ahead.start - ahead.seconds * ahead.speed;
    const limit = position + (GOOD_SECONDS + TIMING_EPSILON) * ahead.speed;
    const taken = this.takenFor(ahead);
    const open = (t: RhythmTarget) => t.pitches.filter((p) => !taken.get(t)?.has(p));
    let closest: RhythmTarget | null = null;
    let distance = Infinity;
    for (const t of this.targets) {
      if (t.at < ahead.start - SEEK_SLACK) continue;
      if (t.at > limit) break;
      const takes = this.anyPitch ? open(t).length > 0 : open(t).includes(pitch);
      const delta = Math.abs((position - t.at) / ahead.speed);
      if (takes && delta < distance) {
        closest = t;
        distance = delta;
      }
    }
    if (!closest) {
      console.info('dewidebug rhythm early press matched nothing in the next pass', {
        pitch,
        start: ahead.start,
        seconds: ahead.seconds,
        pending: ahead.pending,
      });
      return null;
    }
    const grade: NoteGrade = distance <= PERFECT_SECONDS + TIMING_EPSILON ? 'perfect' : 'early';
    const pitches = this.anyPitch ? open(closest) : [pitch];
    pitches.forEach((p, i) => {
      this.record(
        closest,
        p,
        grade,
        nowMs,
        { position, speed: ahead.speed },
        ahead.pending,
        i === 0,
      );
    });
    if (this.anyPitch && !ahead.pending) this.anyUsed = true;
    console.info('dewidebug rhythm early press credited to the next pass', {
      pitch,
      grade,
      target: closest.at,
      secondsBefore: ahead.seconds,
      pending: ahead.pending,
    });
    this.changed();
    return { grade, target: closest };
  }

  judge(
    pitch: number,
    position: number,
    speed: number,
    nowMs: number,
    ahead: PassAhead | null = null,
  ): PressResult {
    this.advance(position, speed, nowMs);
    let closest: RhythmTarget | null = null;
    let distance = Infinity;
    for (let i = this.cursor; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (!t || t.at > position + (GOOD_SECONDS + TIMING_EPSILON) * speed) break;
      const delta = Math.abs((position - t.at) / speed);
      if (delta < distance && this.takes(t, pitch)) {
        closest = t;
        distance = delta;
      }
    }
    if (!closest && ahead && withinEarlyWindow(ahead)) {
      const early = this.credit(pitch, ahead, nowMs);
      if (early) return early;
    }
    let grade: PopGrade = 'wrong';
    if (closest)
      grade =
        distance <= PERFECT_SECONDS + TIMING_EPSILON
          ? 'perfect'
          : position < closest.at
            ? 'early'
            : 'late';
    const pitches = closest && this.anyPitch ? this.openPitches(closest) : [pitch];
    pitches.forEach((p, i) => {
      this.record(closest, p, grade, nowMs, { position, speed }, false, i === 0);
    });
    if (this.anyPitch) this.anyUsed = true;
    this.changed();
    return { grade, target: closest };
  }

  activePops(nowMs: number): HitPop[] {
    this.pops = this.pops.filter((pop) => nowMs - pop.atMs <= POP_DURATION_MS);
    return [...this.pops];
  }

  finish(position: number, speed: number, nowMs: number): void {
    if (this.finished) return;
    console.info('dewidebug rhythm finish', { position });
    this.advance(Infinity, speed, nowMs);
    this.closePass('finish', position);
    this.finished = true;
    this.changed();
  }

  private clear(): void {
    this.judgements = [];
    this.anyUsed = false;
    this.timedHits = [];
    this.upcoming = [];
    this.earlyJudged.clear();
    this.passIndex = 0;
    this.cursor = 0;
    this.totals = emptyStats();
    this.hits.clear();
    this.judged.clear();
    this.pops = [];
    this.finished = false;
    this.lastGrade = null;
  }

  reset(): void {
    this.clear();
    this.changed();
  }
}
