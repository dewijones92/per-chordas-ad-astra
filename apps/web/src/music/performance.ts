import {
  DEFAULT_BPM,
  DEFAULT_VELOCITY,
  TPQ,
  type ScoreModel,
  type ScoreNote,
  type ScoreStaff,
} from './model.ts';
import { pedalledUntil, pedalSpans, stopWhenStruckAgain, type PlayedMeasure } from './pedal.ts';
import { unroll } from './unroll.ts';
import { INNER_NOTE_SHARE, LEFT_HAND_SHARE, tuneOf, voicedParts } from './voicing.ts';
import { grooveForMeter, TWELFTHS_PER_BEAT } from '../drums/grooves.ts';
import { countInBeats, countInBeatSeconds, type CountInPlan } from '../metronome/count-in.ts';
import type { CountIn, Groove } from '@pcaa/shared';

export interface PerfNote {
  pitch: number;
  start: number;
  end: number;
  soundStart?: number;
  soundEnd?: number;
  staff: number;
  velocity: number;
  bar: number;
  grace: boolean;
  source?: ScoreNote;
}

export interface PerfBar {
  measure: number;
  number: number;
  start: number;
  end: number;
  beats: number;
}

export interface PerfClick {
  start: number;
  end: number;
  kind: 'bar' | 'beat' | 'sub';
  groove: Groove;
  beat: number;
  at: number;
  compound: boolean;
  beatSeconds: number;
}

const SIMPLE_GRID = [0, 1.5, 3, 4, 4.5, 6, 7.5, 8, 9, 10.5] as const;
const COMPOUND_GRID = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

export interface Performance {
  title: string;
  notes: PerfNote[];
  bars: PerfBar[];
  clicks: PerfClick[];
  staves: ScoreStaff[];
  duration: number;
  lowest: number;
  highest: number;
  keyFifths: number;
  keyMinor: boolean;
  baseBpm: number | null;
  warnings: string[];
}

interface TempoSegment {
  tick: number;
  seconds: number;
  bpm: number;
}

const TIE_EPSILON = 1e-6;
const SHORTEST_NOTE_SECONDS = 0.03;
const ROLL_STEP_SECONDS = 0.06;
const ROLL_LONGEST_SHARE = 0.5;

interface RawNote {
  pitch: number;
  staff: number;
  velocity: number;
  bar: number;
  grace: boolean;
  source: ScoreNote;
  startTick: number;
  endTick: number;
  soundEndTick: number;
  tie: boolean;
}

function rollChords(notes: readonly PerfNote[], partOf: ReadonlyMap<number, number>): void {
  const chords = new Map<string, PerfNote[]>();
  for (const n of notes) {
    if (!n.source?.roll) continue;
    const key = `${String(partOf.get(n.staff) ?? -1)}:${n.start.toFixed(4)}`;
    chords.set(key, [...(chords.get(key) ?? []), n]);
  }
  for (const chord of chords.values()) {
    if (chord.length < 2) continue;
    const shortest = Math.min(...chord.map((n) => n.end - n.start));
    const step = Math.min(ROLL_STEP_SECONDS, (shortest * ROLL_LONGEST_SHARE) / (chord.length - 1));
    const isDownward = chord.every((n) => n.source?.roll === 'down');
    const order = [...chord].sort((a, b) => (isDownward ? b.pitch - a.pitch : a.pitch - b.pitch));
    order.forEach((n, i) => {
      if (i > 0) n.soundStart = n.start + i * step;
    });
  }
}

function latestAt<T extends { tick: number }>(items: readonly T[], tick: number): T | undefined {
  let found: T | undefined;
  for (const item of items) {
    if (item.tick <= tick + TIE_EPSILON) found = item;
    else break;
  }
  return found;
}

export function buildPerformance(score: ScoreModel): Performance {
  const { order, warnings } = unroll(score.measures, score.voltas);
  const notesByMeasure = new Map<number, typeof score.notes>();
  for (const n of score.notes) {
    const list = notesByMeasure.get(n.measure);
    if (list) list.push(n);
    else notesByMeasure.set(n.measure, [n]);
  }
  const partOf = new Map(score.staves.map((s) => [s.index, s.part]));
  const dynamicsByPart = new Map<number, { tick: number; velocity: number }[]>();
  for (const d of score.dynamics) {
    const list = dynamicsByPart.get(d.part) ?? [];
    list.push(d);
    dynamicsByPart.set(d.part, list);
  }

  const tempoEvents: { tick: number; bpm: number }[] = [];
  const rawNotes: RawNote[] = [];
  const barTicks: { measure: number; number: number; start: number; end: number; beat: number }[] =
    [];

  let played = 0;
  order.forEach((index, occurrence) => {
    const measure = score.measures[index];
    if (!measure) return;
    const shift = played - measure.tick;
    const tempoAtStart = latestAt(score.tempos, measure.tick);
    tempoEvents.push({ tick: played, bpm: tempoAtStart?.bpm ?? DEFAULT_BPM });
    for (const t of score.tempos) {
      if (
        t.tick > measure.tick + TIE_EPSILON &&
        t.tick < measure.tick + measure.ticks - TIE_EPSILON
      ) {
        tempoEvents.push({ tick: t.tick + shift, bpm: t.bpm });
      }
    }
    for (const n of notesByMeasure.get(index) ?? []) {
      const dynamics = dynamicsByPart.get(partOf.get(n.staff) ?? -1) ?? [];
      rawNotes.push({
        pitch: n.pitch,
        staff: n.staff,
        velocity: n.velocity ?? latestAt(dynamics, n.tick)?.velocity ?? DEFAULT_VELOCITY,
        bar: occurrence,
        grace: n.grace,
        startTick: n.tick + shift,
        endTick: n.tick + shift + n.ticks,
        soundEndTick: 0,
        tie: n.tieForward,
        source: n,
      });
    }
    barTicks.push({
      measure: index,
      number: measure.number,
      start: played,
      end: played + measure.ticks,
      beat: measure.beat,
    });
    played += measure.ticks;
  });

  rawNotes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
  const merged: RawNote[] = [];
  const openTies = new Map<string, RawNote[]>();
  for (const n of rawNotes) {
    const key = `${String(n.staff)}:${String(n.pitch)}`;
    const open = (openTies.get(key) ?? []).filter((h) => h.endTick >= n.startTick - 1);
    const held = open.find((h) => Math.abs(h.endTick - n.startTick) < 1);
    if (held) {
      held.endTick = Math.max(held.endTick, n.endTick);
      held.tie = n.tie;
      openTies.set(key, n.tie ? open : open.filter((h) => h !== held));
      continue;
    }
    merged.push(n);
    openTies.set(key, n.tie ? [...open, n] : open);
  }

  const playedMeasures: PlayedMeasure[] = barTicks.map((b) => ({
    measure: b.measure,
    start: b.start,
    end: b.end,
    written: score.measures[b.measure]?.tick ?? 0,
  }));
  for (const n of merged) n.soundEndTick = n.endTick;
  const voiced = voicedParts(score);
  score.parts.forEach((part, index) => {
    const mine = merged.filter((n) => partOf.get(n.staff) === index);
    const spans = pedalSpans(
      score.pedals.filter((p) => p.part === index),
      playedMeasures,
    );
    for (const n of mine) n.soundEndTick = pedalledUntil(spans, n.startTick, n.endTick);
    stopWhenStruckAgain(mine);
    if (!voiced.has(part)) return;
    const tune = tuneOf(mine.filter((n) => n.staff === part.staves[0]));
    for (const n of mine) {
      if (tune.has(n)) continue;
      const share = n.staff === part.staves[0] ? INNER_NOTE_SHARE : LEFT_HAND_SHARE;
      n.velocity = Math.max(1, Math.round(n.velocity * share));
    }
  });

  const segments: TempoSegment[] = [];
  for (const e of tempoEvents.sort((a, b) => a.tick - b.tick)) {
    const last = segments.at(-1);
    if (last && Math.abs(last.tick - e.tick) < TIE_EPSILON) {
      last.bpm = e.bpm;
      continue;
    }
    const seconds = last ? last.seconds + ((e.tick - last.tick) / TPQ) * (60 / last.bpm) : 0;
    if (last?.bpm === e.bpm) continue;
    segments.push({ tick: e.tick, seconds, bpm: e.bpm });
  }
  if (segments.length === 0) segments.push({ tick: 0, seconds: 0, bpm: DEFAULT_BPM });

  let cursor = 0;
  const toSeconds = (tick: number): number => {
    while (cursor > 0 && (segments[cursor]?.tick ?? 0) > tick) cursor -= 1;
    while (cursor + 1 < segments.length && (segments[cursor + 1]?.tick ?? Infinity) <= tick)
      cursor += 1;
    const seg = segments[cursor] ?? { tick: 0, seconds: 0, bpm: DEFAULT_BPM };
    return seg.seconds + ((tick - seg.tick) / TPQ) * (60 / seg.bpm);
  };

  const notes: PerfNote[] = merged.map((n) => {
    const from = toSeconds(n.startTick);
    const until = (tick: number) => Math.max(from + SHORTEST_NOTE_SECONDS, toSeconds(tick));
    return {
      pitch: n.pitch,
      staff: n.staff,
      velocity: n.velocity,
      bar: n.bar,
      grace: n.grace,
      source: n.source,
      start: Math.max(0, from),
      end: until(n.endTick),
      ...(n.soundEndTick === n.endTick ? {} : { soundEnd: until(n.soundEndTick) }),
    };
  });
  rollChords(notes, partOf);
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const bars: PerfBar[] = barTicks.map((b) => ({
    measure: b.measure,
    number: b.number,
    start: toSeconds(b.start),
    end: toSeconds(b.end),
    beats: (b.end - b.start) / Math.max(1, b.beat),
  }));
  const clicks: PerfClick[] = [];
  const beatsIn = (b: { start: number; end: number; beat: number } | undefined) =>
    b ? Math.round((b.end - b.start) / Math.max(1, b.beat)) : 0;
  barTicks.forEach((b, i) => {
    const beat = Math.max(1, b.beat);
    const compound = beat === TPQ * 1.5;
    const next = barTicks[i + 1];
    const pickup = i === 0 && next?.beat === b.beat && beatsIn(next) > beatsIn(b);
    const fullBeats = pickup ? beatsIn(next) : beatsIn(b);
    const offset = pickup ? fullBeats - beatsIn(b) : 0;
    const groove = grooveForMeter(fullBeats, compound);
    if (pickup)
      console.info('dewidebug pickup bar counted as the end of the next', { fullBeats, offset });
    for (let t = b.start, k = offset; t < b.end - 1; t += beat, k++) {
      const beatSeconds = toSeconds(t + beat) - toSeconds(t);
      for (const at of compound ? COMPOUND_GRID : SIMPLE_GRID) {
        const tick = t + (beat * at) / TWELFTHS_PER_BEAT;
        if (at > 0 && tick >= b.end - 1) break;
        const start = toSeconds(tick);
        clicks.push({
          start,
          end: start + 0.05,
          kind: at > 0 ? 'sub' : k === 0 ? 'bar' : 'beat',
          groove,
          beat: k,
          at,
          compound,
          beatSeconds,
        });
      }
    }
  });
  let lowest = Infinity;
  let highest = -Infinity;
  let lastEnd = bars.at(-1)?.end ?? 0;
  for (const n of notes) {
    lowest = Math.min(lowest, n.pitch);
    highest = Math.max(highest, n.pitch);
    lastEnd = Math.max(lastEnd, n.end);
  }
  return {
    title: score.title,
    notes,
    bars,
    clicks,
    staves: score.staves,
    duration: lastEnd,
    lowest: Number.isFinite(lowest) ? lowest : 60,
    highest: Number.isFinite(highest) ? highest : 72,
    keyFifths: score.keys[0]?.fifths ?? 0,
    keyMinor: score.keys[0]?.minor ?? false,
    baseBpm: score.tempos[0]?.bpm ?? null,
    warnings: [...score.warnings, ...warnings],
  };
}

export function barAt(perf: Performance, seconds: number): number {
  let lo = 0;
  let hi = perf.bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((perf.bars[mid]?.start ?? 0) <= seconds) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

export function countInFor(
  perf: Performance,
  from: number,
  speed: number,
  count: CountIn = 'bar',
): CountInPlan | null {
  if (count === 0) return null;
  const index = barAt(perf, from + 1e-6);
  const here = perf.bars[index];
  const bar = here && here.beats >= 2 - 1e-6 ? here : (perf.bars[index + 1] ?? here);
  if (!bar || bar.beats <= 0) return null;
  return {
    beats: countInBeats(bar.beats, count),
    seconds: countInBeatSeconds(bar.end - bar.start, bar.beats, speed),
  };
}
