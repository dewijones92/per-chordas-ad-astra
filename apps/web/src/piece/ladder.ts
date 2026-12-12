import { clampTrainer, MIN_BPM } from '@pcaa/shared';
import { clampBpm, type MetronomeSettings } from '../metronome/scheduler.ts';

export const LADDER_BELOW_BEST = 10;
export const LADDER_START_PERCENT = 70;

export function ladderStart(best: number | undefined, target: number): number {
  const wanted =
    best !== undefined && best > 0
      ? best - LADDER_BELOW_BEST
      : Math.round((target * LADDER_START_PERCENT) / 100);
  return Math.min(clampBpm(target), Math.max(MIN_BPM, wanted));
}

export function ladderSettings(
  base: MetronomeSettings,
  best: number | undefined,
  target: number,
): MetronomeSettings {
  return {
    ...base,
    bpm: ladderStart(best, target),
    trainer: { ...clampTrainer(base.trainer), enabled: true, maxBpm: clampBpm(target) },
  };
}

export const ladderOwner = (pieceId: string, bookmarkId: string): string =>
  `${pieceId}/${bookmarkId}`;
