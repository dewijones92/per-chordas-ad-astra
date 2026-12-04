import { median } from '../ui/numbers.ts';
import type { PerfNote } from './performance.ts';
import type { NoteGrade } from './rhythm-session.ts';
import type { HandSide } from './suggest-fingering.ts';

export const BIAS_MIN_HITS = 8;
export const BIAS_ON_BEAT_MS = 15;
const BIAS_STEP_MS = 5;

export interface Judgement {
  at: number;
  note: PerfNote | null;
  pitch: number;
  grade: NoteGrade | 'wrong';
  offsetMs: number | null;
  wrongs: number;
  waitedMs: number;
}

export type PassEnd = 'wrap' | 'finish' | 'jump';

export interface PassRecord {
  index: number;
  from: number;
  to: number;
  speed: number;
  ended: PassEnd;
  judgements: readonly Judgement[];
}

export function passAccuracy(pass: Pick<PassRecord, 'judgements'>): number {
  const total = pass.judgements.length;
  if (total === 0) return 0;
  const hits = pass.judgements.filter(
    (j) => j.grade === 'perfect' || j.grade === 'early' || j.grade === 'late',
  ).length;
  return hits / total;
}

export function isClean(pass: Pick<PassRecord, 'judgements'>, threshold: number): boolean {
  return pass.judgements.length > 0 && passAccuracy(pass) >= threshold - 1e-9;
}

export interface TimingBias {
  hits: number;
  all: number | null;
  right: number | null;
  left: number | null;
}

const roundBias = (ms: number): number => Math.round(ms / BIAS_STEP_MS) * BIAS_STEP_MS || 0;

function biasOf(offsets: readonly number[]): number | null {
  if (offsets.length < BIAS_MIN_HITS) return null;
  const middle = median(offsets);
  return middle === null ? null : roundBias(middle);
}

export function timingBias(
  judgements: readonly Judgement[],
  sideOf: ((note: PerfNote) => HandSide) | null,
): TimingBias {
  const timed = judgements.filter(
    (j): j is Judgement & { offsetMs: number } =>
      j.offsetMs !== null && (j.grade === 'perfect' || j.grade === 'early' || j.grade === 'late'),
  );
  const offsets = timed.map((j) => j.offsetMs);
  const hand = (side: HandSide): number[] =>
    sideOf === null
      ? []
      : timed.filter((j) => j.note !== null && sideOf(j.note) === side).map((j) => j.offsetMs);
  const right = biasOf(hand('right'));
  const left = biasOf(hand('left'));
  const both = right !== null && left !== null;
  return {
    hits: timed.length,
    all: biasOf(offsets),
    right: both ? right : null,
    left: both ? left : null,
  };
}
