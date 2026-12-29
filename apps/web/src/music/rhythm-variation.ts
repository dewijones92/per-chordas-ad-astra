import type { RhythmVariation } from '@pcaa/shared';
import type { Performance, PerfClick, PerfNote } from './performance.ts';

export type ActiveVariation = Exclude<RhythmVariation, 'off'>;

export const FIRST_SHARE: Readonly<Record<ActiveVariation, number>> = {
  longShort: 0.75,
  shortLong: 0.25,
};

const ONSET_SECONDS = 0.004;
const EQUAL_SLOTS = 0.03;
const ON_GRID = 0.03;
const MIN_NOTE_SECONDS = 0.03;
const SIMPLE_SPANS = [1, 1 / 2, 1 / 4, 1 / 8] as const;
const COMPOUND_SPANS = [1 / 3, 1 / 6, 1 / 12] as const;

export interface VariedPair {
  from: number;
  mid: number;
  movedTo: number;
  to: number;
}

export type PairRefusal = 'unequal slots' | 'not a binary share of the beat' | 'off the beat grid';

export interface VariationFacts {
  beats: number;
  beatsPaired: number;
  beatsTooSparse: number;
  pairs: number;
  refused: Readonly<Record<PairRefusal, number>>;
}

export interface RhythmVariationResult {
  perf: Performance;
  pairs: readonly VariedPair[];
  facts: VariationFacts;
  warp: (seconds: number) => number;
  unwarp: (seconds: number) => number;
}

const identity = (seconds: number): number => seconds;

function unvaried(perf: Performance): RhythmVariationResult {
  return {
    perf,
    pairs: [],
    facts: {
      beats: 0,
      beatsPaired: 0,
      beatsTooSparse: 0,
      pairs: 0,
      refused: { 'unequal slots': 0, 'not a binary share of the beat': 0, 'off the beat grid': 0 },
    },
    warp: identity,
    unwarp: identity,
  };
}

interface Beat {
  start: number;
  end: number;
  compound: boolean;
}

function beatsOf(perf: Performance): Beat[] {
  const heads: PerfClick[] = perf.clicks.filter((c) => c.at === 0);
  const last = perf.bars.at(-1)?.end ?? perf.duration;
  return heads.map((c, i) => ({
    start: c.start,
    end: heads[i + 1]?.start ?? last,
    compound: c.compound,
  }));
}

function onsetsIn(notes: readonly PerfNote[], from: number, beat: Beat): number[] {
  const times: number[] = [];
  for (let next = from; next < notes.length; next++) {
    const n = notes[next];
    if (!n || n.start >= beat.end - ONSET_SECONDS) break;
    if (n.grace) continue;
    const last = times.at(-1);
    if (last === undefined || n.start - last > ONSET_SECONDS) times.push(n.start);
  }
  return times;
}

function refusal(a: number, b: number, c: number, beat: Beat): PairRefusal | null {
  const first = b - a;
  const second = c - b;
  if (Math.abs(first - second) > EQUAL_SLOTS * Math.max(first, second)) return 'unequal slots';
  const span = c - a;
  const share = span / (beat.end - beat.start);
  const spans = beat.compound ? COMPOUND_SPANS : SIMPLE_SPANS;
  if (!spans.some((s) => Math.abs(share - s) <= ON_GRID * s))
    return 'not a binary share of the beat';
  const slot = (a - beat.start) / span;
  if (Math.abs(slot - Math.round(slot)) > ON_GRID) return 'off the beat grid';
  return null;
}

function warpWith(pairs: readonly VariedPair[]) {
  const pairAt = (seconds: number): VariedPair | null => {
    let lo = 0;
    let hi = pairs.length - 1;
    let found: VariedPair | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const pair = pairs[mid];
      if (!pair) break;
      if (pair.from <= seconds) {
        found = pair;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found && seconds < found.to ? found : null;
  };
  const warp = (seconds: number): number => {
    const pair = pairAt(seconds);
    if (!pair) return seconds;
    if (seconds <= pair.mid)
      return (
        pair.from + ((seconds - pair.from) * (pair.movedTo - pair.from)) / (pair.mid - pair.from)
      );
    return pair.movedTo + ((seconds - pair.mid) * (pair.to - pair.movedTo)) / (pair.to - pair.mid);
  };
  const unwarp = (seconds: number): number => {
    const pair = pairAt(seconds);
    if (!pair) return seconds;
    if (seconds <= pair.movedTo)
      return (
        pair.from + ((seconds - pair.from) * (pair.mid - pair.from)) / (pair.movedTo - pair.from)
      );
    return pair.mid + ((seconds - pair.movedTo) * (pair.to - pair.mid)) / (pair.to - pair.movedTo);
  };
  return { warp, unwarp };
}

export function findPairs(
  perf: Performance,
  variation: ActiveVariation,
): { pairs: VariedPair[]; facts: VariationFacts } {
  const share = FIRST_SHARE[variation];
  const beats = beatsOf(perf);
  const pairs: VariedPair[] = [];
  const refused: Record<PairRefusal, number> = {
    'unequal slots': 0,
    'not a binary share of the beat': 0,
    'off the beat grid': 0,
  };
  let beatsPaired = 0;
  let beatsTooSparse = 0;
  let cursor = 0;
  for (const beat of beats) {
    while (
      cursor < perf.notes.length &&
      (perf.notes[cursor]?.start ?? 0) < beat.start - ONSET_SECONDS
    )
      cursor++;
    const times = onsetsIn(perf.notes, cursor, beat);
    if (times.length < 2) {
      beatsTooSparse++;
      continue;
    }
    const before = pairs.length;
    let i = 0;
    while (i + 1 < times.length) {
      const a = times[i] ?? 0;
      const b = times[i + 1] ?? 0;
      const c = times[i + 2] ?? beat.end;
      const why = refusal(a, b, c, beat);
      if (why) {
        refused[why]++;
        i += 1;
        continue;
      }
      pairs.push({ from: a, mid: b, movedTo: a + share * (c - a), to: c });
      i += 2;
    }
    if (pairs.length > before) beatsPaired++;
  }
  return {
    pairs,
    facts: {
      beats: beats.length,
      beatsPaired,
      beatsTooSparse,
      pairs: pairs.length,
      refused,
    },
  };
}

const cache = new WeakMap<Performance, Map<RhythmVariation, RhythmVariationResult>>();

export function varyRhythm(perf: Performance, variation: RhythmVariation): RhythmVariationResult {
  if (variation === 'off') return unvaried(perf);
  const known = cache.get(perf)?.get(variation);
  if (known) return known;
  const { pairs, facts } = findPairs(perf, variation);
  const { warp, unwarp } = warpWith(pairs);
  const notes: PerfNote[] =
    pairs.length === 0
      ? perf.notes
      : perf.notes.map((n) => {
          const start = warp(n.start);
          const soundStart =
            n.soundStart === undefined ? undefined : start + (n.soundStart - n.start);
          const soundEnd = n.soundEnd === undefined ? undefined : warp(n.soundEnd);
          const shortest = (soundStart ?? start) + MIN_NOTE_SECONDS;
          return {
            ...n,
            start,
            end: Math.max(warp(n.end), start + MIN_NOTE_SECONDS),
            ...(soundStart === undefined ? {} : { soundStart }),
            ...(soundEnd === undefined ? {} : { soundEnd: Math.max(soundEnd, shortest) }),
          };
        });
  const result: RhythmVariationResult = {
    perf: pairs.length === 0 ? perf : { ...perf, notes },
    pairs,
    facts,
    warp,
    unwarp,
  };
  console.info('dewidebug rhythm variation built', {
    variation,
    notes: perf.notes.length,
    ...facts,
    changed: pairs.length > 0,
  });
  const byVariation = cache.get(perf) ?? new Map<RhythmVariation, RhythmVariationResult>();
  byVariation.set(variation, result);
  cache.set(perf, byVariation);
  return result;
}
