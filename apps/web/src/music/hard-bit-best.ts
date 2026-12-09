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

function coldSpeed(cold: Pick<ColdTry, 'speed' | 'hand'>): string {
  const percent = speedPercent(cold.speed);
  if (cold.hand === 'right') return units.bestRight(percent);
  if (cold.hand === 'left') return units.bestLeft(percent);
  return `${String(percent)}${units.percent}`;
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
