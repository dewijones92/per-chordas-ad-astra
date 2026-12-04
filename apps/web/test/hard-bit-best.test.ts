import type { HardBit } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { handChoiceOf } from '../src/music/hand-choice.ts';
import { bestChip, bestHandOf } from '../src/music/hard-bit-best.ts';

const hands = [
  { index: 0, role: 'right' },
  { index: 1, role: 'left' },
];

const bit = (over: Partial<HardBit> = {}): HardBit => ({
  id: 'b1',
  name: 'The run',
  from: 0,
  to: 1,
  fromBar: 1,
  toBar: 2,
  bestSpeed: 0,
  ...over,
});

describe('the hand a pass counts for', () => {
  it('follows the hand you play: Right is right, Left is left, Both is both', () => {
    expect(bestHandOf('right')).toBe('right');
    expect(bestHandOf('left')).toBe('left');
    expect(bestHandOf('both')).toBe('both');
  });

  it('counts for both when nothing is played, the lanes are custom, or the piece has no hands', () => {
    expect(bestHandOf('none')).toBe('both');
    expect(bestHandOf('custom')).toBe('both');
    const singleLane = [{ index: 0, role: 'single' }];
    expect(bestHandOf(handChoiceOf(singleLane, { hidden: [], muted: [0] }))).toBe('both');
    expect(bestHandOf(handChoiceOf(hands, { hidden: [], muted: [0, 1] }))).toBe('both');
    expect(bestHandOf(handChoiceOf(hands, { hidden: [], muted: [0] }))).toBe('right');
    expect(bestHandOf(handChoiceOf(hands, { hidden: [0], muted: [] }))).toBe('both');
  });
});

describe('the best speed chip of a hard bit', () => {
  it('lists the right hand, the left hand and both together, only those above zero', () => {
    expect(bestChip(bit({ bestSpeed: 0.6, bestHand: { right: 1, left: 0.85 } }))).toBe(
      '🏆 Right 100% · Left 85% · Both 60%',
    );
    expect(bestChip(bit({ bestHand: { right: 1 } }))).toBe('🏆 Right 100%');
    expect(bestChip(bit({ bestSpeed: 0.6, bestHand: { left: 0.4 } }))).toBe(
      '🏆 Left 40% · Both 60%',
    );
  });

  it('reads exactly as before for a bit with only a hands-together best, or none', () => {
    expect(bestChip(bit({ bestSpeed: 0.6 }))).toBe('🏆 best 60%');
    expect(bestChip(bit({ bestSpeed: 0.6, bestHand: {} }))).toBe('🏆 best 60%');
    expect(bestChip(bit())).toBe('🏆 best 0%');
  });
});
