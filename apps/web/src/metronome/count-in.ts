import type { CountIn, MetronomeSettings } from '@pcaa/shared';
import type { ClickKind } from './click.ts';

export interface CountInPlan {
  beats: number;
  seconds: number;
}

export interface CountInClick {
  index: number;
  at: number;
  kind: ClickKind;
}

export interface CountInPlayback {
  leadSeconds: number;
  cancel: () => void;
}

export interface CountInSource {
  plan: CountInPlan;
  play: (plan: CountInPlan) => Promise<CountInPlayback>;
}

const MIN_COUNT_IN_BEATS = 2;
const MIN_SPEED = 0.01;

export function countInBeats(barBeats: number, count: CountIn = 'bar'): number {
  return count === 'bar' ? Math.max(MIN_COUNT_IN_BEATS, Math.round(barBeats)) : count;
}

export function countInBeatSeconds(barSeconds: number, barBeats: number, speed = 1): number {
  return barSeconds / barBeats / Math.max(MIN_SPEED, speed);
}

export function countInClicks(start: number, plan: CountInPlan): CountInClick[] {
  return Array.from({ length: plan.beats }, (_, index) => ({
    index,
    at: start + index * plan.seconds,
    kind: index === 0 ? 'bar' : 'beat',
  }));
}

export const countInDuration = (plan: CountInPlan): number => plan.beats * plan.seconds;

export function metronomeCountIn(
  settings: Pick<MetronomeSettings, 'bpm' | 'beatsPerBar'>,
): CountInPlan {
  const barSeconds = (settings.beatsPerBar * 60) / settings.bpm;
  return {
    beats: countInBeats(settings.beatsPerBar),
    seconds: countInBeatSeconds(barSeconds, settings.beatsPerBar),
  };
}
