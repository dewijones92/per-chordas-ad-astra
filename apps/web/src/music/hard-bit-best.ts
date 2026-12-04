import {
  bestFor,
  SOLE_USER,
  speedPercent,
  type BestFacts,
  type HardBit,
  type HardBitHand,
} from '@pcaa/shared';
import { strings, units } from '../strings.ts';
import type { HandChoice } from './hand-choice.ts';

export function bestHandOf(choice: HandChoice | 'custom'): HardBitHand {
  return choice === 'right' || choice === 'left' ? choice : 'both';
}

const CHIP_PARTS = [
  ['right', units.bestRight],
  ['left', units.bestLeft],
  ['both', units.bestBoth],
] as const;

export function bestHandParts(bit: BestFacts): string[] | null {
  const speeds = CHIP_PARTS.map(([hand, text]) => ({
    hand,
    text,
    speed: bestFor(SOLE_USER, bit, hand),
  })).filter((part) => part.speed > 0);
  if (!speeds.some((part) => part.hand !== 'both')) return null;
  return speeds.map((part) => part.text(speedPercent(part.speed)));
}

export function bestChip(bit: HardBit): string {
  const parts = bestHandParts(bit);
  return parts
    ? strings.playAlong.bestHands(...parts)
    : strings.playAlong.best(speedPercent(bit.bestSpeed));
}
