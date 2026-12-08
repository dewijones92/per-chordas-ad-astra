import { HEAT_MAX_PLAYS, type BarHeat } from '@pcaa/shared';
import { median } from '../ui/numbers.ts';
import type { PerfNote } from './performance.ts';
import type { NoteGrade } from './rhythm-session.ts';
import type { HandSide } from './suggest-fingering.ts';

export const WHOLE_PASS_EPSILON = 1e-6;
export const BIAS_MIN_HITS = 8;
export const BIAS_ON_BEAT_MS = 15;
const BIAS_STEP_MS = 5;
export const HEAT_KEEP = 0.7;
export const HEAT_ADD = 0.3;
export const HEAT_LEVEL_STARTS = [0.25, 0.5, 0.75] as const;
export const HEAT_MIN_PLAYS = 2;
export const SLOW_WAIT_MS = 2000;
export const WORST_MAX_BARS = 8;
const HEAT_DECIMALS = 10_000;

export interface Judgement {
  at: number;
  note: PerfNote | null;
  pitch: number;
  grade: NoteGrade | 'wrong';
  offsetMs: number | null;
  wrongs: number;
  waitedMs: number;
  revealed?: boolean;
}

export type PassEnd = 'wrap' | 'finish' | 'jump';

export interface PassRecord {
  index: number;
  from: number;
  to: number;
  speed: number;
  ended: PassEnd;
  judgements: readonly Judgement[];
  anyKey?: boolean;
  selfCheck?: boolean;
}

export function raisesBest(pass: Pick<PassRecord, 'anyKey'>): boolean {
  return pass.anyKey !== true;
}

export interface PassCheck {
  clean: boolean;
  whole: boolean;
  judged: number;
  accuracy: number;
  empty: boolean;
}

export function passAccuracy(pass: Pick<PassRecord, 'judgements' | 'selfCheck'>): number {
  const total = pass.judgements.length;
  if (total === 0) return 0;
  if (pass.selfCheck === true) return pass.judgements.some((j) => j.grade === 'wrong') ? 0 : 1;
  const hits = pass.judgements.filter(
    (j) => j.grade === 'perfect' || j.grade === 'early' || j.grade === 'late',
  ).length;
  return hits / total;
}

export function isClean(
  pass: Pick<PassRecord, 'judgements' | 'selfCheck'>,
  threshold: number,
): boolean {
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

export type BadReason = 'missed' | 'wrong' | 'slow' | 'revealed';
export type HeatLevel = 0 | 1 | 2 | 3;

function reasonsOf(j: Judgement): BadReason[] {
  const reasons: BadReason[] = [];
  if (j.grade === 'missed') reasons.push('missed');
  if (j.grade === 'wrong' || j.wrongs > 0) reasons.push('wrong');
  if (j.waitedMs >= SLOW_WAIT_MS) reasons.push('slow');
  if (j.revealed === true) reasons.push('revealed');
  return reasons;
}

export function barBadness(
  pass: Pick<PassRecord, 'judgements'>,
  barOf: (seconds: number) => number | null,
): Map<number, BadReason[]> {
  const bars = new Map<number, BadReason[]>();
  for (const j of pass.judgements) {
    const bar = barOf(j.at);
    if (bar === null) continue;
    const known = bars.get(bar) ?? [];
    for (const reason of reasonsOf(j)) if (!known.includes(reason)) known.push(reason);
    bars.set(bar, known);
  }
  return bars;
}

export function nextHeat(current: BarHeat | undefined, bad: boolean): BarHeat {
  const heat = (current?.heat ?? 0) * HEAT_KEEP + (bad ? HEAT_ADD : 0);
  return {
    heat: Math.min(1, Math.round(heat * HEAT_DECIMALS) / HEAT_DECIMALS),
    plays: Math.min(HEAT_MAX_PLAYS, (current?.plays ?? 0) + 1),
  };
}

export function heatLevel(entry: BarHeat | undefined): HeatLevel {
  if (!entry || entry.plays < HEAT_MIN_PLAYS) return 0;
  const [one, two, three] = HEAT_LEVEL_STARTS;
  if (entry.heat >= three) return 3;
  if (entry.heat >= two) return 2;
  return entry.heat >= one ? 1 : 0;
}

export interface WorstRun {
  from: number;
  to: number;
  peak: number;
}

export function worstRun(
  bars: readonly { measure: number }[],
  trouble: Readonly<Record<string, BarHeat>>,
): WorstRun | null {
  const heatAt = (index: number): number => {
    const bar = bars[index];
    const entry = bar ? trouble[String(bar.measure)] : undefined;
    return entry && heatLevel(entry) > 0 ? entry.heat : -1;
  };
  let peak = -1;
  let at = -1;
  for (let i = 0; i < bars.length; i++) {
    const heat = heatAt(i);
    if (heat > peak) {
      peak = heat;
      at = i;
    }
  }
  if (at < 0) return null;
  let from = at;
  let to = at;
  while (to - from + 1 < WORST_MAX_BARS) {
    const left = from > 0 ? heatAt(from - 1) : -1;
    const right = to < bars.length - 1 ? heatAt(to + 1) : -1;
    if (left < 0 && right < 0) break;
    if (left >= right) from -= 1;
    else to += 1;
  }
  return { from, to, peak };
}
