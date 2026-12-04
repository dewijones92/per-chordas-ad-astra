import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAP_CLICK,
  DEFAULT_PLAY_ALONG,
  GapClick,
  gapSilent,
  MetronomeSettings,
  PlayAlongPrefs,
} from '../src/prefs.ts';

const gap = (play: number, mute: number, enabled = true): GapClick => ({ enabled, play, mute });
const silentBars = (g: GapClick, bars: number) =>
  Array.from({ length: bars }, (_, bar) => gapSilent(bar, g));

describe('gapSilent', () => {
  it('plays the first bars of each cycle and goes quiet for the rest', () => {
    expect(silentBars(gap(2, 2), 8)).toEqual([false, false, true, true, false, false, true, true]);
    expect(silentBars(gap(1, 3), 8)).toEqual([false, true, true, true, false, true, true, true]);
    expect(silentBars(gap(3, 1), 8)).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(silentBars(gap(1, 1), 4)).toEqual([false, true, false, true]);
  });

  it('opens with sounding bars, so the first bar is never silent', () => {
    for (const play of [1, 2, 16])
      for (const mute of [1, 2, 16]) expect(gapSilent(0, gap(play, mute))).toBe(false);
  });

  it('never silences anything while it is off', () => {
    expect(silentBars(gap(1, 1, false), 6).every((silent) => !silent)).toBe(true);
    expect(silentBars(gap(2, 2, false), 6).every((silent) => !silent)).toBe(true);
  });

  it('keeps cycling a long way in', () => {
    expect(gapSilent(1000, gap(2, 2))).toBe(false);
    expect(gapSilent(1002, gap(2, 2))).toBe(true);
    expect(gapSilent(1003, gap(2, 2))).toBe(true);
    expect(gapSilent(1004, gap(2, 2))).toBe(false);
  });
});

describe('the gap click shape', () => {
  it('is off, two bars on and two bars off, unless chosen', () => {
    expect(DEFAULT_GAP_CLICK).toEqual({ enabled: false, play: 2, mute: 2 });
  });

  it('takes one to sixteen whole bars each way and nothing else', () => {
    expect(GapClick.safeParse(gap(1, 16)).success).toBe(true);
    expect(GapClick.safeParse(gap(16, 1)).success).toBe(true);
    for (const bad of [0, 17, 2.5, -1]) {
      expect(GapClick.safeParse(gap(bad, 2)).success).toBe(false);
      expect(GapClick.safeParse(gap(2, bad)).success).toBe(false);
    }
    expect(GapClick.safeParse({ enabled: 'yes', play: 2, mute: 2 }).success).toBe(false);
  });
});

describe('the metronome and the gap click', () => {
  const older = {
    bpm: 80,
    beatsPerBar: 4,
    subdivision: 1,
    accentFirstBeat: true,
    trainer: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 160 },
  };

  it('read from before the gap click as off, two bars on and two off', () => {
    expect(MetronomeSettings.parse(older).gap).toEqual({ enabled: false, play: 2, mute: 2 });
  });

  it('keep the gap that was chosen, and refuse one out of range', () => {
    const chosen = gap(3, 1);
    expect(MetronomeSettings.parse({ ...older, gap: chosen }).gap).toEqual(chosen);
    expect(MetronomeSettings.safeParse({ ...older, gap: gap(0, 1) }).success).toBe(false);
    expect(MetronomeSettings.safeParse({ ...older, gap: gap(1, 17) }).success).toBe(false);
  });
});

describe('the play-along and the gap click', () => {
  const older = {
    speed: 1,
    loop: null,
    hidden: [],
    muted: [],
    full: false,
    position: 0,
  };

  it('read from before the gap click as off, two bars on and two off, and equal to the defaults', () => {
    expect(PlayAlongPrefs.parse(older).clickGap).toEqual({ enabled: false, play: 2, mute: 2 });
    expect(DEFAULT_PLAY_ALONG.clickGap).toEqual({ enabled: false, play: 2, mute: 2 });
    expect(PlayAlongPrefs.parse(older)).toEqual(DEFAULT_PLAY_ALONG);
  });

  it('keep the gap that was chosen, and refuse one out of range', () => {
    const chosen = gap(1, 3);
    expect(PlayAlongPrefs.parse({ ...older, clickGap: chosen }).clickGap).toEqual(chosen);
    expect(PlayAlongPrefs.safeParse({ ...older, clickGap: gap(2, 0) }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, clickGap: gap(17, 2) }).success).toBe(false);
  });
});
