import type { PerformanceFile } from '@pcaa/shared';
import type { PerfBar, PerfNote, Performance } from './performance.ts';
import type { ExactSound } from './sound-desk.ts';

export interface MatchedPerformance {
  notes: PerfNote[];
  matched: number;
  sound: ExactSound;
}

interface Sounding {
  start: number;
  bar: number;
  notes: PerfNote[];
}

interface Pressed {
  start: number;
  end: number;
  velocity: number;
}

const SAME_MOMENT_SECONDS = 0.005;
const FARTHEST_SECONDS = 0.25;
const MOST_APART_SECONDS = 0.15;
const LONGEST_ROLL_SECONDS = 0.5;

function add<T>(map: Map<number, T[]>, key: number, item: T): void {
  const known = map.get(key);
  if (known) known.push(item);
  else map.set(key, [item]);
}

function soundingsByPitch(notes: readonly PerfNote[]): Map<number, Sounding[]> {
  const found = new Map<number, Sounding[]>();
  for (const note of notes) {
    const last = found.get(note.pitch)?.at(-1);
    if (last && note.start - last.start < SAME_MOMENT_SECONDS) last.notes.push(note);
    else add(found, note.pitch, { start: note.start, bar: note.bar, notes: [note] });
  }
  return found;
}

function pressedByPitch(file: PerformanceFile): Map<number, Pressed[]> {
  const found = new Map<number, Pressed[]>();
  for (const [start, end, pitch, velocity] of [...file.notes].sort((a, b) => a[0] - b[0]))
    add(found, pitch, { start, end, velocity });
  return found;
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? null;
}

function driftByBar(pairs: ReadonlyMap<Sounding, Pressed>): Map<number, number> {
  const seen = new Map<number, number[]>();
  for (const [sounding, pressed] of pairs) add(seen, sounding.bar, pressed.start - sounding.start);
  const drift = new Map<number, number>();
  for (const [bar, apart] of seen) {
    const middle = median(apart);
    if (middle !== null) drift.set(bar, middle);
  }
  return drift;
}

function pairInOrder(
  soundings: readonly Sounding[],
  pressed: readonly Pressed[],
  drift: ReadonlyMap<number, number>,
  firstApart: number,
): Map<Sounding, Pressed> {
  const pairs = new Map<Sounding, Pressed>();
  let running = firstApart;
  let next = 0;
  for (const sounding of soundings) {
    const expected = sounding.start + (drift.get(sounding.bar) ?? running);
    let nearest = -1;
    let least = FARTHEST_SECONDS;
    for (let i = next; i < pressed.length; i++) {
      const away = Math.abs((pressed[i]?.start ?? Infinity) - expected);
      if (away <= least) {
        nearest = i;
        least = away;
      }
    }
    const found = pressed[nearest];
    if (!found) continue;
    pairs.set(sounding, found);
    running = found.start - sounding.start;
    next = nearest + 1;
  }
  return pairs;
}

function pairAll(
  soundings: ReadonlyMap<number, Sounding[]>,
  pressed: ReadonlyMap<number, Pressed[]>,
  firstApart: number,
): Map<Sounding, Pressed> {
  const pairs = new Map<Sounding, Pressed>();
  const uneven: [Sounding[], Pressed[]][] = [];
  for (const [pitch, wanted] of soundings) {
    const keys = pressed.get(pitch) ?? [];
    if (keys.length !== wanted.length) {
      uneven.push([wanted, keys]);
      continue;
    }
    wanted.forEach((sounding, i) => {
      const key = keys[i];
      if (key) pairs.set(sounding, key);
    });
  }
  const drift = driftByBar(pairs);
  for (const [wanted, keys] of uneven)
    for (const [sounding, key] of pairInOrder(wanted, keys, drift, firstApart))
      pairs.set(sounding, key);
  return pairs;
}

function driftOfEveryBar(
  bars: readonly PerfBar[],
  known: ReadonlyMap<number, number>,
  firstApart: number,
): number[] {
  let last = firstApart;
  return bars.map((_, i) => {
    last = known.get(i) ?? last;
    return last;
  });
}

function onScoreTime(
  points: PerformanceFile['limiter'],
  bars: readonly PerfBar[],
  drift: readonly number[],
): [number, number][] {
  let bar = 0;
  let latest = 0;
  return points.map(([at, gain]) => {
    while (bar + 1 < bars.length && (bars[bar + 1]?.start ?? 0) + (drift[bar + 1] ?? 0) <= at)
      bar += 1;
    latest = Math.max(latest, at - (drift[bar] ?? 0));
    return [latest, gain];
  });
}

export function matchPerformance(perf: Performance, file: PerformanceFile): MatchedPerformance {
  const pressed = pressedByPitch(file);
  const firstPress = Math.min(...file.notes.map(([start]) => start));
  const firstApart = firstPress - (perf.notes[0]?.start ?? 0);
  const pairs = pairAll(soundingsByPitch(perf.notes), pressed, firstApart);
  const drift = driftOfEveryBar(perf.bars, driftByBar(pairs), firstApart);

  const played = new Map<PerfNote, PerfNote>();
  for (const [sounding, key] of pairs) {
    const isLoose = sounding.notes.some((n) => n.grace || n.source?.roll !== undefined);
    const latest = isLoose ? LONGEST_ROLL_SECONDS : MOST_APART_SECONDS;
    const apart = key.start - sounding.start - (drift[sounding.bar] ?? firstApart);
    const kept = Math.max(-MOST_APART_SECONDS, Math.min(latest, apart));
    const soundStart = Math.max(0, sounding.start + kept);
    for (const note of sounding.notes)
      played.set(note, {
        ...note,
        velocity: key.velocity,
        soundStart,
        soundEnd: soundStart + key.end - key.start,
      });
  }
  return {
    notes: perf.notes.map((n) => played.get(n) ?? n),
    matched: played.size,
    sound: {
      room: file.room,
      level: file.level,
      limiter: onScoreTime(file.limiter, perf.bars, drift),
    },
  };
}
