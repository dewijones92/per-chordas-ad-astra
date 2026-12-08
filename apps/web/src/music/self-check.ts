import { passAccuracy, type Judgement, type PassEnd, type PassRecord } from './pass-record.ts';

export const REACTION_SECONDS = 0.3;
const SLACK = 1e-3;

export interface SelfCheckBar {
  start: number;
  end: number;
}

export interface SelfCheckScore {
  bars: readonly SelfCheckBar[];
  onsets: readonly number[];
}

export type SelfCheckVerdict = 'clean' | 'wrong';

export interface SelfCheckView {
  marks: number;
  last: SelfCheckVerdict | null;
  lastMarks: number;
  passes: number;
  finished: boolean;
}

export function barIndexAt(bars: readonly SelfCheckBar[], seconds: number): number {
  let found = -1;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (!bar || bar.start > seconds + SLACK) break;
    found = i;
  }
  return found;
}

export class SelfCheckSession {
  private bars: readonly SelfCheckBar[] = [];
  private onsets: readonly number[] = [];
  private marks: number[] = [];
  private passFrom = 0;
  private passIndex = 0;
  private finished = false;
  private last: SelfCheckVerdict | null = null;
  private lastMarks = 0;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  onPass: ((pass: PassRecord) => void) | null = null;

  constructor(private readonly speedOf: () => number = () => 1) {}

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

  view(_version?: number): SelfCheckView {
    return {
      marks: this.marks.length,
      last: this.last,
      lastMarks: this.lastMarks,
      passes: this.passIndex,
      finished: this.finished,
    };
  }

  setScore(score: SelfCheckScore, song: number): void {
    this.bars = score.bars;
    this.onsets = score.onsets;
    this.marks = [];
    this.passIndex = 0;
    this.last = null;
    this.lastMarks = 0;
    this.finished = false;
    this.rewindTo(song);
  }

  jumpTo(song: number): void {
    if (this.marks.length > 0) this.closePass('jump', Math.max(...this.marks) + SLACK);
    else
      console.info('dewidebug self-check seek: nothing marked, the part pass is not recorded', {
        from: this.passFrom,
        song,
      });
    this.rewindTo(song);
  }

  mark(position: number): void {
    const speed = this.speedOf();
    const at = Math.max(this.passFrom, position - REACTION_SECONDS * speed);
    this.marks.push(at);
    console.info('dewidebug self-check marked wrong', {
      position,
      markedAt: at,
      bar: barIndexAt(this.bars, at),
      reactionSeconds: REACTION_SECONDS,
      speed,
      pass: this.passIndex,
      marksThisPass: this.marks.length,
    });
    this.changed();
  }

  provisional(to: number): PassRecord {
    return {
      index: this.passIndex,
      from: this.passFrom,
      to,
      speed: this.speedOf(),
      ended: 'wrap',
      judgements: this.judgementsFor(this.passFrom, to),
      selfCheck: true,
    };
  }

  targetsBetween(from: number, to: number): number {
    return this.onsets.filter((at) => at >= from - SLACK && at < to).length;
  }

  private judgementsFor(from: number, to: number): Judgement[] {
    const marked = new Map<number, number>();
    for (const at of this.marks) {
      const index = barIndexAt(this.bars, at);
      if (index >= 0) marked.set(index, (marked.get(index) ?? 0) + 1);
    }
    const judgements: Judgement[] = [];
    this.bars.forEach((bar, index) => {
      const inRange = bar.end > from + SLACK && bar.start < to - SLACK;
      const wrongs = marked.get(index) ?? 0;
      if (!inRange && wrongs === 0) return;
      judgements.push({
        at: Math.max(bar.start, from),
        note: null,
        pitch: 0,
        grade: wrongs > 0 ? 'wrong' : 'perfect',
        offsetMs: null,
        wrongs,
        waitedMs: 0,
      });
    });
    return judgements;
  }

  private closePass(ended: PassEnd, to: number): void {
    const pass: PassRecord = { ...this.provisional(to), ended };
    const marks = this.marks.length;
    this.marks = [];
    this.passIndex += 1;
    if (ended === 'wrap' || ended === 'finish') {
      this.last = marks === 0 ? 'clean' : 'wrong';
      this.lastMarks = marks;
    }
    console.info('dewidebug self-check pass settled', {
      index: pass.index,
      ended,
      marks,
      bars: pass.judgements.length,
      accuracy: passAccuracy(pass),
      from: pass.from,
      to: pass.to,
    });
    this.onPass?.(pass);
  }

  private rewindTo(song: number): void {
    this.passFrom = song;
    this.marks = [];
    this.finished = false;
    console.info('dewidebug self-check seek', { song });
    this.changed();
  }

  passEnded(
    loop: { start: number; end: number },
    next: { start: number; end: number } = loop,
  ): void {
    this.closePass('wrap', loop.end);
    this.rewindTo(next.start);
  }

  finish(position: number): void {
    if (this.finished) return;
    this.closePass('finish', position);
    this.finished = true;
    this.changed();
  }

  reset(): void {
    this.marks = [];
    this.passIndex = 0;
    this.last = null;
    this.lastMarks = 0;
    this.finished = false;
    this.changed();
  }
}
