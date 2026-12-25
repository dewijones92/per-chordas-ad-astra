import {
  bestFor,
  SOLE_USER,
  speedPercent,
  type BestFacts,
  type ColdTry,
  type HardBit,
  type HardBitHand,
} from '@pcaa/shared';
import { ago } from '../library/sort.ts';
import { strings, tips, units } from '../strings.ts';
import { shortDay } from '../ui/format-day.ts';
import type { HandChoice } from './hand-choice.ts';

export function bestHandOf(choice: HandChoice | 'custom'): HardBitHand {
  return choice === 'right' || choice === 'left' ? choice : 'both';
}

const CHIP_HANDS = ['right', 'left', 'both'] as const;

function handSpeed(hand: HardBitHand, percent: number): string {
  if (hand === 'right') return units.bestRight(percent);
  if (hand === 'left') return units.bestLeft(percent);
  return units.bestBoth(percent);
}

export function bestHandParts(bit: BestFacts): string[] | null {
  const speeds = CHIP_HANDS.map((hand) => ({
    hand,
    speed: bestFor(SOLE_USER, bit, hand),
  })).filter((part) => part.speed > 0);
  if (!speeds.some((part) => part.hand !== 'both')) return null;
  return speeds.map((part) => handSpeed(part.hand, speedPercent(part.speed)));
}

function coldSpeed(cold: Pick<ColdTry, 'speed' | 'hand'>): string {
  const percent = speedPercent(cold.speed);
  return cold.hand === 'right' || cold.hand === 'left'
    ? handSpeed(cold.hand, percent)
    : `${String(percent)}${units.percent}`;
}

export function coldChip(cold: ColdTry): string {
  return strings.playAlong.cold(coldSpeed(cold), cold.clean);
}

export function coldTip(cold: ColdTry, nowMs: number): string {
  const when = ago(Date.parse(cold.at), nowMs);
  return tips.playAlong.cold(shortDay(cold.day), when, coldSpeed(cold), cold.clean);
}

export function bestChip(bit: HardBit): string {
  const parts = bestHandParts(bit);
  return parts
    ? strings.playAlong.bestHands(...parts)
    : strings.playAlong.best(speedPercent(bit.bestSpeed));
}
