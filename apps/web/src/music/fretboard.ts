import { STANDARD_TUNING } from '../tuner/notes.ts';
import { onsetGroups } from './hands.ts';
import type { ScoreModel } from './model.ts';
import type { PerfNote } from './performance.ts';

export const MAX_FRET = 24;
const SHOWN_FRETS = 12;
const REACH = 4;
const EASY_REACH = 3;
const FINGERS = 4;
const RELEASE_SECONDS = 0.05;
const FULL_CUT_SECONDS = 0.5;
const MOST_STRUCK = 8;
const BEAM = 12;
const SHAPES = 16;
const UNPLAYED_COST = 1000;
const OUTER_NOTE_COST = 5;
const CUT_COST = 10;
const STRETCH_COST = 4;
const SHIFT_COST = 1;
const HEIGHT_COST = 0.15;
const FRET_COST = 0.05;

export interface Stop {
  string: number;
  fret: number;
}

export interface Spot extends Stop {
  given: boolean;
  until: number;
  cut: boolean;
}

export type OffNeck = 'low' | 'high' | 'crowded';

export interface NeckOptions {
  open: readonly number[];
  shift: number;
  topFret: number;
  keyUp?: (n: PerfNote) => number;
}

export interface NeckPlan {
  spots: ReadonlyMap<PerfNote, Spot>;
  off: ReadonlyMap<PerfNote, OffNeck>;
  highest: number;
}

interface Placed {
  stop: Stop;
  notes: PerfNote[];
}

interface Moment {
  at: number;
  given: Placed[];
  loose: { pitch: number; notes: PerfNote[] }[];
}

interface Shape {
  stops: readonly (Stop | null)[];
  cost: number;
}

interface Held extends Stop {
  end: number;
  notes: readonly PerfNote[];
}

interface State {
  cost: number;
  hand: number;
  held: readonly Held[];
  stopped: readonly { held: Held; cut: boolean }[];
  shape: Shape;
  parent: State | null;
}

const NO_SHAPE: Shape = { stops: [], cost: 0 };

export function neckTuning(
  score: Pick<ScoreModel, 'parts' | 'staves'>,
  notes: readonly PerfNote[],
): readonly number[] {
  const shown = new Set(notes.map((n) => n.staff));
  const named = score.staves
    .filter((s) => shown.has(s.index))
    .map((s) => score.parts[s.part]?.tuning)
    .find((tuning) => tuning !== undefined);
  return named ?? STANDARD_TUNING.strings;
}

export function reachable(stops: readonly Stop[]): boolean {
  const pressed = stops.filter((s) => s.fret > 0);
  if (pressed.length === 0) return true;
  const low = Math.min(...pressed.map((s) => s.fret));
  if (Math.max(...pressed.map((s) => s.fret)) - low > REACH) return false;
  if (pressed.length <= FINGERS) return true;
  const barred = pressed.filter((s) => s.fret === low).map((s) => s.string);
  if (pressed.length - barred.length + 1 > FINGERS) return false;
  const from = Math.min(...barred);
  const to = Math.max(...barred);
  return !stops.some((s) => s.fret === 0 && s.string > from && s.string < to);
}

function givenStop(n: PerfNote, options: NeckOptions): Stop | null {
  const fretted = n.source?.fretted;
  if (!fretted) return null;
  const string = options.open.length - fretted.string;
  const open = options.open[string];
  if (open === undefined || fretted.fret < 0 || fretted.fret > options.topFret) return null;
  return open + fretted.fret === n.pitch + options.shift ? { string, fret: fretted.fret } : null;
}

function momentOf(
  group: readonly PerfNote[],
  options: NeckOptions,
  off: Map<PerfNote, OffNeck>,
): Moment {
  const lowest = Math.min(...options.open);
  const highest = Math.max(...options.open) + options.topFret;
  const given: Placed[] = [];
  const rest: PerfNote[] = [];
  for (const n of group) {
    const stop = givenStop(n, options);
    const rival = stop ? given.find((g) => g.stop.string === stop.string) : undefined;
    if (!stop) rest.push(n);
    else if (!rival) given.push({ stop, notes: [n] });
    else if (rival.stop.fret === stop.fret) rival.notes.push(n);
    else rest.push(n);
  }
  const loose: Moment['loose'] = [];
  for (const n of rest) {
    const pitch = n.pitch + options.shift;
    const same =
      given.find((g) => (options.open[g.stop.string] ?? 0) + g.stop.fret === pitch) ??
      loose.find((l) => l.pitch === pitch);
    if (same) same.notes.push(n);
    else if (pitch < lowest) off.set(n, 'low');
    else if (pitch > highest) off.set(n, 'high');
    else loose.push({ pitch, notes: [n] });
  }
  return { at: group[0]?.start ?? 0, given, loose };
}

function mostWanted(count: number): Set<number> {
  const order = [count - 1, 0, ...Array.from({ length: count }, (_, i) => count - 2 - i)];
  return new Set(order.filter((i) => i >= 0).slice(0, MOST_STRUCK));
}

function shapesFor(
  pitches: readonly number[],
  given: readonly Stop[],
  options: NeckOptions,
): Shape[] {
  if (pitches.length === 0) return [NO_SHAPE];
  const limited = reachable(given);
  const wanted = pitches.length > MOST_STRUCK ? mostWanted(pitches.length) : null;
  const free = options.open.length - given.length;
  const found: Shape[] = [];
  const place = (index: number, stops: readonly (Stop | null)[], left: number, cost: number) => {
    const pitch = pitches[index];
    if (pitch === undefined) {
      const frets = [...given, ...stops].flatMap((s) => (s && s.fret > 0 ? [s.fret] : []));
      const span = frets.length > 0 ? Math.max(...frets) - Math.min(...frets) : 0;
      found.push({ stops, cost: cost + Math.max(0, span - EASY_REACH) * STRETCH_COST });
      return;
    }
    if (left > 0) {
      const outer = index === 0 || index === pitches.length - 1 ? OUTER_NOTE_COST : 0;
      place(index + 1, [...stops, null], left - 1, cost + UNPLAYED_COST + outer);
    }
    if (wanted && !wanted.has(index)) return;
    const down = [...given, ...stops.filter((s) => s !== null)];
    options.open.forEach((open, string) => {
      const fret = pitch - open;
      if (fret < 0 || fret > options.topFret || down.some((s) => s.string === string)) return;
      const stop = { string, fret };
      if (limited && !reachable([...down, stop])) return;
      place(index + 1, [...stops, stop], left, cost + fret * FRET_COST);
    });
  };
  let skips = Math.max(0, pitches.length - free);
  while (found.length === 0) {
    place(0, [], skips, 0);
    skips += 1;
  }
  return found.sort((a, b) => a.cost - b.cost).slice(0, SHAPES);
}

function handAt(from: number, frets: readonly number[]): number {
  if (frets.length === 0) return from;
  const low = Math.min(...frets);
  const least = Math.max(1, Math.min(low, Math.max(...frets) - EASY_REACH));
  return Math.min(low, Math.max(least, from));
}

function letGo(kept: readonly Held[], now: readonly Stop[]): Held | undefined {
  const pressed = now.filter((s) => s.fret > 0).map((s) => s.fret);
  const centre = pressed.reduce((sum, f) => sum + f, 0) / Math.max(1, pressed.length);
  const farthest = kept
    .filter((h) => h.fret > 0)
    .sort((a, b) => Math.abs(b.fret - centre) - Math.abs(a.fret - centre));
  return farthest[0] ?? kept[0];
}

function step(state: State, moment: Moment, shape: Shape, keyUp: (n: PerfNote) => number): State {
  const placed: Placed[] = [...moment.given];
  shape.stops.forEach((stop, i) => {
    const notes = moment.loose[i]?.notes;
    if (stop && notes) placed.push({ stop, notes });
  });
  const now = placed.map((p) => p.stop);
  const stopped: { held: Held; cut: boolean }[] = [];
  const struckAgain = new Map<number, Held>();
  let kept: Held[] = [];
  for (const h of state.held) {
    if (h.end <= moment.at + RELEASE_SECONDS) {
      if (now.some((s) => s.string === h.string)) stopped.push({ held: h, cut: false });
      continue;
    }
    const rival = now.find((s) => s.string === h.string);
    if (!rival) kept.push(h);
    else if (rival.fret === h.fret) struckAgain.set(h.string, h);
    else stopped.push({ held: h, cut: true });
  }
  if (reachable(now)) {
    while (!reachable([...now, ...kept])) {
      const gone = letGo(kept, now);
      if (!gone) break;
      stopped.push({ held: gone, cut: true });
      kept = kept.filter((h) => h !== gone);
    }
  }
  const pressed = [...now, ...kept].filter((s) => s.fret > 0).map((s) => s.fret);
  const hand = now.length === 0 ? state.hand : handAt(state.hand, pressed);
  const cutCost = stopped
    .filter((s) => s.cut)
    .reduce((sum, s) => sum + Math.min(1, (s.held.end - moment.at) / FULL_CUT_SECONDS), 0);
  const struck = placed.map(({ stop, notes }): Held => {
    const before = struckAgain.get(stop.string)?.notes.filter((n) => keyUp(n) > moment.at) ?? [];
    const ringing = [...before, ...notes];
    return { ...stop, end: Math.max(...ringing.map(keyUp)), notes: ringing };
  });
  return {
    cost:
      state.cost +
      shape.cost +
      cutCost * CUT_COST +
      Math.abs(hand - state.hand) * SHIFT_COST +
      hand * HEIGHT_COST,
    hand,
    held: [...kept, ...struck],
    stopped,
    shape,
    parent: state,
  };
}

function situation(state: State): string {
  const held = state.held
    .map((h) => `${String(h.string)}.${String(h.fret)}.${String(Math.round(h.end * 100))}`)
    .sort()
    .join(' ');
  return `${String(state.hand)}|${held}`;
}

function bestOf(states: State[]): State[] {
  const seen = new Set<string>();
  const kept: State[] = [];
  for (const s of states.sort((a, b) => a.cost - b.cost)) {
    const key = situation(s);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(s);
    if (kept.length === BEAM) break;
  }
  return kept;
}

export function planNeck(notes: readonly PerfNote[], options: NeckOptions): NeckPlan {
  const started = performance.now();
  const keyUp = options.keyUp ?? ((n: PerfNote) => n.end);
  const spots = new Map<PerfNote, Spot>();
  const off = new Map<PerfNote, OffNeck>();
  const moments = onsetGroups(notes).map((group) => momentOf(group, options, off));
  const known = new Map<string, Shape[]>();
  let beam: State[] = [{ cost: 0, hand: 1, held: [], stopped: [], shape: NO_SHAPE, parent: null }];
  for (const moment of moments) {
    const given = moment.given.map((g) => g.stop);
    const pitches = moment.loose.map((l) => l.pitch);
    const key = `${pitches.join(' ')}|${given.map((s) => `${String(s.string)}.${String(s.fret)}`).join(' ')}`;
    const shapes = known.get(key) ?? shapesFor(pitches, given, options);
    known.set(key, shapes);
    beam = bestOf(beam.flatMap((s) => shapes.map((shape) => step(s, moment, shape, keyUp))));
  }
  let highest = 0;
  const put = (n: PerfNote, stop: Stop, given: boolean) => {
    spots.set(n, { ...stop, given, until: Infinity, cut: false });
    highest = Math.max(highest, stop.fret);
  };
  const path: State[] = [];
  let last: State | null = beam[0] ?? null;
  while (last?.parent) {
    path.push(last);
    last = last.parent;
  }
  path.reverse().forEach((state, i) => {
    const moment = moments[i];
    if (!moment) return;
    for (const { held, cut } of state.stopped)
      for (const n of held.notes) {
        const spot = spots.get(n);
        if (!spot) continue;
        spot.until = moment.at;
        spot.cut = cut && keyUp(n) > moment.at + RELEASE_SECONDS;
      }
    for (const g of moment.given) for (const n of g.notes) put(n, g.stop, true);
    moment.loose.forEach((l, k) => {
      const stop = state.shape.stops[k];
      for (const n of l.notes)
        if (stop) put(n, stop, false);
        else off.set(n, 'crowded');
    });
  });
  console.info('dewidebug neck planned', {
    notes: notes.length,
    moments: moments.length,
    open: options.open.join(' '),
    shift: options.shift,
    ...neckCounts({ spots, off, highest }),
    highest,
    cost: Math.round(beam[0]?.cost ?? 0),
    ms: Math.round(performance.now() - started),
  });
  return { spots, off, highest };
}

export interface NeckCounts {
  given: number;
  guessed: number;
  cut: number;
  off: number;
}

export function neckCounts(plan: NeckPlan): NeckCounts {
  const spots = [...plan.spots.values()];
  const given = spots.filter((s) => s.given).length;
  return {
    given,
    guessed: spots.length - given,
    cut: spots.filter((s) => s.cut).length,
    off: plan.off.size,
  };
}

export interface LitSpot extends Stop {
  note: PerfNote;
  given: boolean;
}

export interface NeckMoment {
  lit: LitSpot[];
  off: { note: PerfNote; why: OffNeck | 'cut' }[];
}

export function neckAt(
  plan: NeckPlan,
  sounding: readonly PerfNote[],
  position: number,
): NeckMoment {
  const lit = new Map<number, LitSpot>();
  const off: NeckMoment['off'] = [];
  for (const note of sounding) {
    const spot = plan.spots.get(note);
    const why = plan.off.get(note);
    if (why) off.push({ note, why });
    if (!spot) continue;
    if (position < spot.until) {
      const given = spot.given || lit.get(spot.string)?.given === true;
      lit.set(spot.string, { string: spot.string, fret: spot.fret, given, note });
    } else if (spot.cut) off.push({ note, why: 'cut' });
  }
  return { lit: [...lit.values()].sort((a, b) => a.string - b.string), off };
}

export function shownFrets(plan: NeckPlan, capo: number): number {
  return Math.max(SHOWN_FRETS, plan.highest + capo);
}
