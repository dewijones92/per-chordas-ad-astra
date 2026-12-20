import { describe, expect, it } from 'vitest';
import {
  BUILD_FULL_SHA,
  BUILD_SHORT_SHA,
  HASH_COLOURS,
  fullShaFrom,
  hashChips,
  shortSha,
} from '../src/sync/build-info.ts';

describe('HASH_COLOURS', () => {
  it('covers exactly the sixteen hex characters', () => {
    expect(Object.keys(HASH_COLOURS).sort()).toEqual(Array.from('0123456789abcdef'));
  });

  it('gives every character its own background colour', () => {
    const backgrounds = Object.values(HASH_COLOURS).map((colour) => colour.bg);
    expect(new Set(backgrounds).size).toBe(16);
  });

  it('only ever pairs a colour with a black or a white character', () => {
    for (const colour of Object.values(HASH_COLOURS)) {
      expect(['#000000', '#ffffff']).toContain(colour.fg);
    }
  });

  it('names every colour, so a photographed badge can be read back', () => {
    for (const colour of Object.values(HASH_COLOURS)) {
      expect(colour.name.length).toBeGreaterThan(0);
    }
  });
});

describe('fullShaFrom', () => {
  it('accepts a full or short sha and lowercases it', () => {
    expect(fullShaFrom('AFC7810')).toBe('afc7810');
    expect(fullShaFrom('a'.repeat(40))).toBe('a'.repeat(40));
    expect(fullShaFrom('  afc7810  ')).toBe('afc7810');
  });

  it('rejects anything that is not a hex sha', () => {
    expect(fullShaFrom('')).toBe('');
    expect(fullShaFrom('dev')).toBe('');
    expect(fullShaFrom('xyz1234')).toBe('');
    expect(fullShaFrom('abc12')).toBe('');
    expect(fullShaFrom(undefined)).toBe('');
    expect(fullShaFrom(42)).toBe('');
  });
});

describe('shortSha', () => {
  it('takes the first seven characters', () => {
    expect(shortSha('afc7810deadbeef')).toBe('afc7810');
  });

  it('falls back to dev when there is no sha', () => {
    expect(shortSha('')).toBe('dev');
  });
});

describe('hashChips', () => {
  it('colours each character from the palette, in order', () => {
    const chips = hashChips('a0f');
    expect(chips.map((chip) => chip.char)).toEqual(['a', '0', 'f']);
    expect(chips[0]?.bg).toBe(HASH_COLOURS['a']?.bg);
    expect(chips[0]?.name).toBe('Purple');
    expect(chips[1]?.name).toBe('Black');
    expect(chips[2]?.name).toBe('Pink');
  });
});

describe('this build', () => {
  it('has no injected sha under test, so it reads as a local build', () => {
    expect(BUILD_FULL_SHA).toBe('');
    expect(BUILD_SHORT_SHA).toBe('dev');
  });
});
