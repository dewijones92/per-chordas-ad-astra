import { describe, expect, it } from 'vitest';
import { isWarmUp, TodayPiece } from '../src/today.ts';

describe('isWarmUp', () => {
  it('accepts warm-up and warmup in any case, with stray spaces around the tag', () => {
    for (const tag of ['warm-up', 'Warm-up', 'WARM-UP', 'warmup', 'WarmUp', '  Warm-Up  ']) {
      expect(isWarmUp([tag]), tag).toBe(true);
    }
  });

  it('accepts the Mandarin tag', () => {
    expect(isWarmUp(['暖身'])).toBe(true);
    expect(isWarmUp([' 暖身 '])).toBe(true);
    expect(isWarmUp(['暖身曲'])).toBe(false);
  });

  it('finds the tag among others', () => {
    expect(isWarmUp(['etude', 'Warm-up', 'guitar'])).toBe(true);
  });

  it('refuses a tag that only contains or resembles the word', () => {
    for (const tag of ['warm-ups', 'warm up', 'warm', 'cool-down', 'pre-warm-up', '']) {
      expect(isWarmUp([tag]), tag).toBe(false);
    }
    expect(isWarmUp([])).toBe(false);
  });
});

describe('practise-today facts and tags', () => {
  it('default to no tags, so an older server’s answer still parses', () => {
    const parsed = TodayPiece.parse({
      id: 'scales',
      title: 'Scales',
      pinned: false,
      targetBpm: null,
      lastPractisedAt: null,
      bestBpm: null,
      bits: [],
    });
    expect(parsed.tags).toEqual([]);
  });

  it('keep the tags a piece has', () => {
    const parsed = TodayPiece.parse({
      id: 'scales',
      title: 'Scales',
      pinned: false,
      targetBpm: null,
      lastPractisedAt: null,
      bestBpm: null,
      bits: [],
      tags: ['Warm-up', 'technique'],
    });
    expect(parsed.tags).toEqual(['Warm-up', 'technique']);
  });
});
