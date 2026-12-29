import { describe, expect, it } from 'vitest';
import {
  heardShare,
  MAX_VOICES,
  pianoLevel,
  releaseFor,
  strikesOf,
  voiceToDrop,
  type Sounding,
} from '../src/music/strikes.ts';

const scheduled = (pitch: number, when: number, velocity: number, duration: number) => ({
  note: { pitch, velocity, start: when, end: when + duration },
  when,
  duration,
});

const voice = (over: Partial<Sounding> = {}): Sounding => ({
  level: 1,
  start: 0,
  end: 4,
  release: 0.5,
  stopAt: 4.5,
  ...over,
});

describe('striking the keys', () => {
  it('strikes a key once when two hands share it, as loud and as long as either asks', () => {
    expect(
      strikesOf([
        scheduled(60, 1, 50, 2),
        scheduled(64, 1, 70, 1),
        scheduled(60, 1.001, 90, 1),
        scheduled(60, 1.5, 40, 1),
      ]),
    ).toEqual([
      { pitch: 60, velocity: 90, when: 1, duration: 2 },
      { pitch: 64, velocity: 70, when: 1, duration: 1 },
      { pitch: 60, velocity: 40, when: 1.5, duration: 1 },
    ]);
  });

  it('moves the keys to another key, and never off the end of the piano', () => {
    const low = [scheduled(22, 1, 50, 1), scheduled(60, 1, 50, 1), scheduled(107, 1, 50, 1)];
    expect(strikesOf(low, -3).map((s) => s.pitch)).toEqual([31, 57, 104]);
    expect(strikesOf(low, 3).map((s) => s.pitch)).toEqual([25, 63, 98]);
  });

  it('lets a held note die away slower than a short one', () => {
    expect(releaseFor(0.4)).toBe(0.28);
    expect(releaseFor(0.41)).toBe(0.5);
  });

  it('knows how much of a fading note is left', () => {
    expect(heardShare(voice(), 3)).toBe(1);
    expect(heardShare(voice(), 4.25)).toBeCloseTo(0.25, 9);
    expect(heardShare(voice(), 5)).toBe(0);
  });
});

describe('the most notes that sound at once', () => {
  const crowd = (count: number) => Array.from({ length: count }, () => voice());

  it('drops nothing while there is room, and does not count what has gone quiet', () => {
    expect(voiceToDrop(crowd(MAX_VOICES - 1), 1)).toBeNull();
    const gone = voice({ stopAt: 0.5 });
    expect(voiceToDrop([...crowd(MAX_VOICES - 1), gone], 1)).toBeNull();
  });

  it('drops the one heard least: a quiet one, or one that has rung for long', () => {
    const quiet = voice({ level: 0.1 });
    expect(voiceToDrop([...crowd(MAX_VOICES), quiet], 1)).toBe(quiet);
    const old = voice({ start: -20 });
    expect(voiceToDrop([...crowd(MAX_VOICES), old], 1)).toBe(old);
  });

  it('drops another one for every note of a chord', () => {
    const sounding = crowd(MAX_VOICES);
    const dropped = [1, 2, 3].map(() => {
      const least = voiceToDrop(sounding, 1);
      if (least) least.givesWay = true;
      sounding.push(voice({ start: 1 }));
      return least;
    });
    expect(new Set(dropped).size).toBe(3);
    expect(dropped).not.toContain(null);
    expect(sounding.filter((one) => !one.givesWay)).toHaveLength(MAX_VOICES);
  });
});

describe('the level of a whole piece', () => {
  const piece = (velocity: number, count: number) => ({
    duration: 10,
    notes: Array.from({ length: count }, (_, i) => ({
      pitch: 60,
      start: i * (10 / count),
      end: i * (10 / count) + 0.5,
      staff: 0,
      velocity,
      bar: 0,
      grace: false,
    })),
  });

  it('is higher for quiet, thin music and lower for loud, thick music, within limits', () => {
    const thin = pianoLevel(piece(40, 10));
    const thick = pianoLevel(piece(110, 400));
    expect(thin).toBe(1.6);
    expect(thick).toBeLessThan(thin);
    expect(thick).toBeGreaterThanOrEqual(0.55);
    expect(pianoLevel({ notes: [], duration: 0 })).toBe(1);
  });
});
