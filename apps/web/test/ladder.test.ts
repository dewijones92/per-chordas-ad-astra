import type { MetronomeSettings } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { bpmForBar, defaultSettings } from '../src/metronome/scheduler.ts';
import { ladderOwner, ladderSettings, ladderStart } from '../src/piece/ladder.ts';

const base = () => ({
  ...defaultSettings(),
  beatsPerBar: 3,
  subdivision: 2 as const,
  trainer: { enabled: false, stepBpm: 5, everyBars: 2, maxBpm: 160 },
});

const rungs = (settings: MetronomeSettings, bars: number) =>
  Array.from({ length: bars }, (_, bar) => bpmForBar(settings, bar));

describe('where a tempo ladder starts', () => {
  it('is ten under the best the person has recorded on the spot', () => {
    expect(ladderStart(80, 100)).toBe(70);
    expect(ladderStart(90, 120)).toBe(80);
  });

  it('is 70% of the target when there is no best yet, rounded to a whole tempo', () => {
    expect(ladderStart(undefined, 100)).toBe(70);
    expect(ladderStart(undefined, 120)).toBe(84);
    expect(ladderStart(undefined, 45)).toBe(32);
    expect(ladderStart(0, 100)).toBe(70);
  });

  it('is never below the metronome’s slowest tempo', () => {
    expect(ladderStart(25, 100)).toBe(20);
    expect(ladderStart(undefined, 20)).toBe(20);
    expect(ladderStart(undefined, 25)).toBe(20);
  });

  it('is never above the target, so a best at or past the target holds at it from the first bar', () => {
    expect(ladderStart(95, 100)).toBe(85);
    expect(ladderStart(100, 100)).toBe(90);
    expect(ladderStart(150, 100)).toBe(100);
  });
});

describe('the settings a ladder runs on', () => {
  it('start at the start tempo, with the trainer on and the target as its ceiling', () => {
    const settings = ladderSettings(base(), 80, 100);

    expect(settings.bpm).toBe(70);
    expect(settings.trainer).toEqual({ enabled: true, stepBpm: 5, everyBars: 2, maxBpm: 100 });
  });

  it('keep every other setting the person has, and leave theirs alone', () => {
    const own = base();
    const before = JSON.stringify(own);

    const settings = ladderSettings(own, undefined, 100);

    expect(settings).toEqual({
      ...own,
      bpm: 70,
      trainer: { enabled: true, stepBpm: 5, everyBars: 2, maxBpm: 100 },
    });
    expect(JSON.stringify(own)).toBe(before);
  });

  it('take the step and the bars from the speed trainer even while it is switched off', () => {
    const own = base();
    own.trainer = { enabled: false, stepBpm: 8, everyBars: 3, maxBpm: 90 };

    const settings = ladderSettings(own, 80, 100);

    expect(settings.trainer).toEqual({ enabled: true, stepBpm: 8, everyBars: 3, maxBpm: 100 });
  });

  it('keep the trainer’s own limits on the step and the bars', () => {
    const own = base();
    own.trainer = { enabled: true, stepBpm: 500, everyBars: 0, maxBpm: 160 };

    const settings = ladderSettings(own, 80, 100);

    expect(settings.trainer.stepBpm).toBe(40);
    expect(settings.trainer.everyBars).toBe(1);
  });

  it('climb through the metronome’s own bpmForBar: a step every N bars, then hold at the target', () => {
    const settings = ladderSettings(base(), 80, 100);

    expect(rungs(settings, 14)).toEqual([70, 70, 75, 75, 80, 80, 85, 85, 90, 90, 95, 95, 100, 100]);
    expect(bpmForBar(settings, 50)).toBe(100);
    expect(bpmForBar(settings, 1000)).toBe(100);
  });

  it('end exactly on the target when the step does not divide the climb', () => {
    const own = base();
    own.trainer = { enabled: true, stepBpm: 15, everyBars: 1, maxBpm: 160 };

    const settings = ladderSettings(own, 80, 100);

    expect(rungs(settings, 5)).toEqual([70, 85, 100, 100, 100]);
  });

  it('hold at the target from the first bar when there is nothing to climb', () => {
    const settings = ladderSettings(base(), 150, 100);

    expect(settings.bpm).toBe(100);
    expect(rungs(settings, 4)).toEqual([100, 100, 100, 100]);
  });
});

describe('who owns a running ladder', () => {
  it('is the piece and the spot together, so two spots never share one', () => {
    expect(ladderOwner('etude', 'm1')).toBe('etude/m1');
    expect(ladderOwner('etude', 'm1')).not.toBe(ladderOwner('etude', 'm2'));
    expect(ladderOwner('etude', 'm1')).not.toBe(ladderOwner('waltz', 'm1'));
  });
});
