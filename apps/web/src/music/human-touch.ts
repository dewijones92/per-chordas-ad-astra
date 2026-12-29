import type { ScoreModel, ScorePart } from './model.ts';
import type { PerfNote, Performance } from './performance.ts';
import { hasOwnLoudness, isPianoPart, tuneOf } from './voicing.ts';

export interface Touch {
  swell: boolean;
  spread: boolean;
  pedal: boolean;
}

export interface HumanTouch {
  notes: PerfNote[];
  touches: Touch[];
}

interface Shaped {
  note: PerfNote;
  isRight: boolean;
  velocity: number;
  start: number;
  end: number;
}

const SEED = 20_261;
const RANDOM_STEP = 16_807;
const RANDOM_RANGE = 2_147_483_647;

const PHRASE_BARS = 4;
const SWELL_SHARE = 0.1;
const SWELL_CENTRE_BAR = 1.8;
const MIDDLE_OF_TUNE = 69;
const LOUDER_PER_SEMITONE = 0.35;
const MOST_LOUDER = 5;
const UNDER_TUNE_SHARE = 0.72;
const LEFT_HAND_SHARE = 0.68;
const LEFT_INNER_SHARE = 0.9;
const FIRST_BEAT_SHARE = 1.06;
const GRACE_SHARE = 0.7;
const LOUDNESS_SPREAD = 0.02;

const TUNE_LATER_SECONDS = 0.008;
const LEFT_EARLIER_SECONDS = 0.006;
const START_SPREAD_SECONDS = 0.004;

const PEDAL_CATCHES_SECONDS = 0.05;
const PEDAL_LIFTS_SECONDS = 0.02;
const LAST_PEDAL_SECONDS = 1.5;
const HIGHEST_BASS = 52;

const RESTRIKE_SECONDS = 0.05;
const NEIGHBOUR_EARLY_SECONDS = 0.12;
const NEIGHBOUR_RINGS_SECONDS = 0.22;
const NEIGHBOUR_RIGHT = 2;
const NEIGHBOUR_LEFT = 1;
const SHORTEST_SECONDS = 0.03;
const SAME_MOMENT_SECONDS = 0.001;

const BARS_PER_LOUDNESS_MARK = 16;
const BARS_PER_TEMPO_MARK = 4;

function seededSpread(): () => number {
  let state = SEED;
  const next = () => {
    state = (state * RANDOM_STEP) % RANDOM_RANGE;
    return state / RANDOM_RANGE;
  };
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

const momentOf = (note: PerfNote): string => note.start.toFixed(3);

function swellAt(bar: number): number {
  const away = Math.abs((bar % PHRASE_BARS) - SWELL_CENTRE_BAR) / SWELL_CENTRE_BAR;
  return 1 + SWELL_SHARE * (1 - away);
}

function pedalChanges(perf: Performance, left: readonly PerfNote[]): number[] {
  const byBar = new Map<number, PerfNote[]>();
  for (const n of left) byBar.set(n.bar, [...(byBar.get(n.bar) ?? []), n]);
  const changes: number[] = [];
  perf.bars.forEach((bar, i) => {
    changes.push(bar.start + PEDAL_CATCHES_SECONDS);
    const secondBeat = bar.start + (bar.end - bar.start) / Math.max(1, bar.beats);
    let lowest: number | null = null;
    for (const n of byBar.get(i) ?? []) {
      const isNewBass = lowest !== null && n.pitch < lowest && n.pitch <= HIGHEST_BASS;
      if (isNewBass && n.start >= secondBeat - SAME_MOMENT_SECONDS)
        changes.push(n.start + PEDAL_CATCHES_SECONDS);
      lowest = Math.min(lowest ?? n.pitch, n.pitch);
    }
  });
  changes.push(perf.duration + LAST_PEDAL_SECONDS);
  return changes;
}

function pedalKeeps(changes: readonly number[], end: number): number {
  const caught = changes.findLastIndex((at) => at <= end);
  const lifted = caught < 0 ? undefined : changes[caught + 1];
  return lifted === undefined ? end : lifted + PEDAL_LIFTS_SECONDS;
}

function stopSmearing(shaped: Shaped[]): void {
  shaped.sort((a, b) => a.start - b.start || a.note.pitch - b.note.pitch);
  shaped.forEach((ringing, i) => {
    const near = ringing.isRight ? NEIGHBOUR_RIGHT : NEIGHBOUR_LEFT;
    for (let k = i + 1; k < shaped.length; k++) {
      const next = shaped[k];
      if (!next || next.start >= ringing.end) return;
      const apart = Math.abs(next.note.pitch - ringing.note.pitch);
      if (apart === 0 && next.start > ringing.start + RESTRIKE_SECONDS) {
        ringing.end = next.start;
        return;
      }
      const isNeighbour = next.isRight === ringing.isRight && apart > 0 && apart <= near;
      if (isNeighbour && next.start > ringing.note.end - NEIGHBOUR_EARLY_SECONDS) {
        const letGo = Math.max(ringing.note.end, next.start) + NEIGHBOUR_RINGS_SECONDS;
        ringing.end = Math.min(ringing.end, letGo);
        return;
      }
    }
  });
}

function shapePart(
  perf: Performance,
  part: ScorePart,
  touch: Touch,
  spread: () => number,
): Shaped[] {
  const mine = perf.notes.filter((n) => part.staves.includes(n.staff));
  const left = mine.filter((n) => n.staff !== part.staves[0]);
  const tune = tuneOf(mine.filter((n) => n.staff === part.staves[0]));
  const topOfLeft = new Map<string, number>();
  for (const n of left)
    topOfLeft.set(momentOf(n), Math.max(topOfLeft.get(momentOf(n)) ?? 0, n.pitch));

  const loudnessOf = (n: PerfNote): number => {
    const level = n.velocity * (touch.swell ? swellAt(n.bar) : 1);
    const grace = n.grace ? GRACE_SHARE : 1;
    if (tune.has(n)) {
      const higher = LOUDER_PER_SEMITONE * (n.pitch - MIDDLE_OF_TUNE);
      return level * grace + Math.max(-MOST_LOUDER, Math.min(MOST_LOUDER, higher));
    }
    if (n.staff === part.staves[0]) return level * grace * UNDER_TUNE_SHARE;
    const isTop = topOfLeft.get(momentOf(n)) === n.pitch;
    const isFirstBeat = Math.abs(n.start - (perf.bars[n.bar]?.start ?? -1)) < SAME_MOMENT_SECONDS;
    return (
      level *
      grace *
      LEFT_HAND_SHARE *
      (isTop ? 1 : LEFT_INNER_SHARE) *
      (isFirstBeat ? FIRST_BEAT_SHARE : 1)
    );
  };
  const handOffset = (n: PerfNote): number => {
    if (n.soundStart !== undefined) return 0;
    if (tune.has(n)) return TUNE_LATER_SECONDS;
    return n.staff === part.staves[0] ? 0 : -LEFT_EARLIER_SECONDS;
  };

  const changes = touch.pedal ? pedalChanges(perf, left) : [];
  const startOfKey = new Map<string, number>();
  const shaped = mine.map((note): Shaped => {
    const loudness = loudnessOf(note) * (1 + LOUDNESS_SPREAD * spread());
    const wobble = START_SPREAD_SECONDS * spread();
    const written = note.soundStart ?? note.start;
    const key = `${momentOf(note)}:${String(note.pitch)}`;
    const start =
      startOfKey.get(key) ??
      (touch.spread ? Math.max(0, written + handOffset(note) + wobble) : written);
    startOfKey.set(key, start);
    return {
      note,
      isRight: note.staff === part.staves[0],
      velocity: Math.max(1, Math.min(127, loudness)),
      start,
      end: touch.pedal ? pedalKeeps(changes, note.end) : (note.soundEnd ?? note.end),
    };
  });
  if (touch.pedal) stopSmearing(shaped);
  return shaped;
}

export function humanTouch(score: ScoreModel, perf: Performance): HumanTouch | null {
  const spread = seededSpread();
  const played = new Map<PerfNote, PerfNote>();
  const touches: Touch[] = [];
  score.parts.forEach((part, index) => {
    if (!isPianoPart(part) || hasOwnLoudness(score, part.staves)) return;
    const loudnessMarks = score.dynamics.filter((d) => d.part === index).length;
    const touch: Touch = {
      swell: loudnessMarks <= 1 + score.measures.length / BARS_PER_LOUDNESS_MARK,
      spread: score.tempos.length <= 1 + score.measures.length / BARS_PER_TEMPO_MARK,
      pedal: !score.pedals.some((p) => p.part === index),
    };
    touches.push(touch);
    for (const { note, velocity, start, end } of shapePart(perf, part, touch, spread))
      played.set(note, {
        ...note,
        velocity,
        soundStart: start,
        soundEnd: Math.max(end, start + SHORTEST_SECONDS),
      });
  });
  if (touches.length === 0) return null;
  return { notes: perf.notes.map((n) => played.get(n) ?? n), touches };
}
