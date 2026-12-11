import { describe, expect, it } from 'vitest';
import {
  clampTrainer,
  DEFAULT_SPEED_TRAINER,
  MAX_BPM,
  MetronomeSettings,
  MIN_BPM,
  SpeedTrainer,
  TRAINER_EVERY_MAX,
  TRAINER_EVERY_MIN,
  TRAINER_STEP_MAX,
  TRAINER_STEP_MIN,
} from '../src/prefs.ts';

const trainer = (patch: Partial<SpeedTrainer>): SpeedTrainer => ({
  ...DEFAULT_SPEED_TRAINER,
  ...patch,
});

describe('the speed trainer limits', () => {
  it('are one set of numbers that the schema accepts at both ends', () => {
    for (const stepBpm of [TRAINER_STEP_MIN, TRAINER_STEP_MAX]) {
      expect(SpeedTrainer.safeParse(trainer({ stepBpm })).success).toBe(true);
    }
    for (const everyBars of [TRAINER_EVERY_MIN, TRAINER_EVERY_MAX]) {
      expect(SpeedTrainer.safeParse(trainer({ everyBars })).success).toBe(true);
    }
    for (const maxBpm of [MIN_BPM, MAX_BPM]) {
      expect(SpeedTrainer.safeParse(trainer({ maxBpm })).success).toBe(true);
    }
  });

  it('are inside what a stored settings file may already hold, so none is refused by the server', () => {
    expect(TRAINER_STEP_MIN).toBeGreaterThanOrEqual(1);
    expect(TRAINER_STEP_MAX).toBeLessThanOrEqual(1000);
    expect(TRAINER_EVERY_MAX).toBeLessThanOrEqual(1000);
  });
});

describe('clampTrainer', () => {
  it('leaves a trainer that is in range as it is', () => {
    const fine = trainer({ enabled: true, stepBpm: 10, everyBars: 8, maxBpm: 120 });
    expect(clampTrainer(fine)).toEqual(fine);
  });

  it('pulls every field into its limits and rounds to whole numbers', () => {
    expect(
      clampTrainer(trainer({ enabled: true, stepBpm: 5000, everyBars: 0, maxBpm: 9999 })),
    ).toEqual({
      enabled: true,
      stepBpm: TRAINER_STEP_MAX,
      everyBars: TRAINER_EVERY_MIN,
      maxBpm: MAX_BPM,
    });
    expect(clampTrainer(trainer({ stepBpm: -3, everyBars: 999, maxBpm: 3 }))).toMatchObject({
      stepBpm: TRAINER_STEP_MIN,
      everyBars: TRAINER_EVERY_MAX,
      maxBpm: MIN_BPM,
    });
    expect(clampTrainer(trainer({ stepBpm: 2.6, everyBars: 3.2 }))).toMatchObject({
      stepBpm: 3,
      everyBars: 3,
    });
  });

  it('replaces a value that is not a number with the default', () => {
    const junk = { enabled: true, stepBpm: 'fast', everyBars: null, maxBpm: Number.NaN };
    expect(clampTrainer(junk as unknown as SpeedTrainer)).toEqual({
      ...DEFAULT_SPEED_TRAINER,
      enabled: true,
    });
  });

  it('always makes something a whole settings object accepts', () => {
    const settings = {
      bpm: 90,
      beatsPerBar: 4,
      subdivision: 1,
      accentFirstBeat: true,
      trainer: clampTrainer(trainer({ stepBpm: 5000, everyBars: -1, maxBpm: 12 })),
      sound: 'click',
      groove: 'rock',
      gap: { enabled: false, play: 2, mute: 2 },
    };
    expect(MetronomeSettings.safeParse(settings).success).toBe(true);
  });
});
