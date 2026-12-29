import { onThePiano } from './keys.ts';
import { gainFor } from './samples.ts';
import type { PerfNote } from './performance.ts';
import type { Scheduled, Timed } from './transport.ts';

export interface Playable extends Timed {
  pitch: number;
  velocity: number;
}

export interface Strike {
  pitch: number;
  velocity: number;
  when: number;
  duration: number;
}

export interface Sounding {
  level: number;
  start: number;
  end: number;
  release: number;
  stopAt: number;
  givesWay?: boolean;
}

export const MAX_VOICES = 64;

const SAME_MOMENT_SECONDS = 0.005;
const RING_DECAY_SECONDS = 2.5;
const SHORT_NOTE_SECONDS = 0.4;
export const KEY_RELEASE_SECONDS = 0.28;
const HELD_NOTE_RELEASE_SECONDS = 0.5;

const WANTED_LOUDNESS = 0.13;
const SAMPLE_LOUDNESS = 0.042;
const COUNTED_SECONDS = 1.5;
const LOWEST_LEVEL = 0.55;
const HIGHEST_LEVEL = 1.6;

export function strikesOf(scheduled: readonly Scheduled<Playable>[], transpose = 0): Strike[] {
  const strikes: Strike[] = [];
  for (const { note, when, duration } of scheduled) {
    const pitch = onThePiano(note.pitch + transpose);
    const same = strikes.find(
      (s) => s.pitch === pitch && Math.abs(s.when - when) < SAME_MOMENT_SECONDS,
    );
    if (same) {
      same.velocity = Math.max(same.velocity, note.velocity);
      same.duration = Math.max(same.duration, duration);
    } else strikes.push({ pitch, velocity: note.velocity, when, duration });
  }
  return strikes;
}

export function releaseFor(seconds: number): number {
  return seconds > SHORT_NOTE_SECONDS ? HELD_NOTE_RELEASE_SECONDS : KEY_RELEASE_SECONDS;
}

export function heardShare(voice: Sounding, at: number): number {
  if (at <= voice.end) return 1;
  return Math.max(0, 1 - (at - voice.end) / voice.release) ** 2;
}

function stillHeard(voice: Sounding, at: number): number {
  const rung = Math.exp(-Math.max(0, at - voice.start) / RING_DECAY_SECONDS);
  return voice.level * rung * heardShare(voice, at);
}

export function voiceToDrop<T extends Sounding>(voices: Iterable<T>, at: number): T | null {
  const alive = [...voices].filter((voice) => voice.stopAt > at && !voice.givesWay);
  if (alive.length < MAX_VOICES) return null;
  return alive.reduce((least, voice) =>
    stillHeard(voice, at) < stillHeard(least, at) ? voice : least,
  );
}

export function pianoLevel(perf: { notes: readonly PerfNote[]; duration: number }): number {
  const energy = perf.notes.reduce((sum, n) => {
    const seconds = Math.min(COUNTED_SECONDS, (n.soundEnd ?? n.end) - n.start);
    return sum + (gainFor(n.velocity) * SAMPLE_LOUDNESS) ** 2 * seconds;
  }, 0);
  if (energy <= 0 || perf.duration <= 0) return 1;
  const level = WANTED_LOUDNESS / Math.sqrt(energy / perf.duration);
  return Math.min(HIGHEST_LEVEL, Math.max(LOWEST_LEVEL, level));
}
