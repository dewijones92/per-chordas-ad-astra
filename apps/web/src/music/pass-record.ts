import type { PerfNote } from './performance.ts';
import type { NoteGrade } from './rhythm-session.ts';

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
