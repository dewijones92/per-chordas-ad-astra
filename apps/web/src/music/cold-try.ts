import { coldDue, type ColdTry, type HardBitHand, type PlayMode } from '@pcaa/shared';
import { dayOf } from './loop-ribbons.ts';
import { isClean, type PassRecord } from './pass-record.ts';

export type ColdVerdict = { record: true } | { record: false; why: string };

export interface ColdCandidate {
  stored: ColdTry | undefined;
  nowMs: number;
  anyKey: boolean;
  varied: boolean;
}

export function coldVerdict(pass: ColdCandidate): ColdVerdict {
  if (pass.anyKey) return { record: false, why: 'the pass was tapped on any key' };
  if (pass.varied) return { record: false, why: 'the pass was played in a varied rhythm' };
  if (!coldDue(pass.stored, dayOf(pass.nowMs))) {
    return { record: false, why: 'a cold try is already on record for today or a later day' };
  }
  return { record: true };
}

export function passCleanFor(
  pass: Pick<PassRecord, 'judgements' | 'selfCheck'>,
  mode: PlayMode,
  accuracy: number,
): boolean | undefined {
  if (mode === 'off' || pass.judgements.length === 0) return undefined;
  if (mode === 'wait') return pass.judgements.every((j) => j.wrongs === 0 && j.revealed !== true);
  return isClean(pass, accuracy);
}

export function coldTryOf(
  nowMs: number,
  speed: number,
  hand: HardBitHand,
  clean: boolean | undefined,
): ColdTry {
  return {
    day: dayOf(nowMs),
    at: new Date(nowMs).toISOString(),
    speed,
    hand,
    ...(clean === undefined ? {} : { clean }),
  };
}
