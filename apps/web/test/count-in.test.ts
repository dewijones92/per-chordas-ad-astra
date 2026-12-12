import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLICK_PITCH_HZ } from '../src/metronome/click.ts';
import {
  countInBeatSeconds,
  countInBeats,
  countInClicks,
  countInDuration,
  metronomeCountIn,
} from '../src/metronome/count-in.ts';
import { MetronomeEngine } from '../src/metronome/engine.ts';
import { countInFor } from '../src/music/performance.ts';
import { installFakeAudio } from './fake-audio.ts';

describe('how many beats a count-in has', () => {
  it('is the bar’s beats, rounded, and never fewer than two', () => {
    expect(countInBeats(4)).toBe(4);
    expect(countInBeats(3)).toBe(3);
    expect(countInBeats(3.4)).toBe(3);
    expect(countInBeats(6)).toBe(6);
    expect(countInBeats(1)).toBe(2);
    expect(countInBeats(1.2)).toBe(2);
  });

  it('is the chosen number of beats when one is chosen, whatever the bar', () => {
    expect(countInBeats(4, 2)).toBe(2);
    expect(countInBeats(3, 8)).toBe(8);
    expect(countInBeats(4, 'bar')).toBe(4);
  });
});

describe('how long each beat of a count-in lasts', () => {
  it('is the bar’s length over its beats, slower when the speed is lower', () => {
    expect(countInBeatSeconds(2, 4)).toBeCloseTo(0.5, 9);
    expect(countInBeatSeconds(2, 4, 0.5)).toBeCloseTo(1, 9);
    expect(countInBeatSeconds(1.5, 3, 2)).toBeCloseTo(0.25, 9);
  });

  it('never divides by a speed near zero', () => {
    expect(countInBeatSeconds(2, 4, 0)).toBeCloseTo(0.5 / 0.01, 9);
  });
});

describe('where the clicks of a count-in fall', () => {
  it('puts the first on the start, the rest a beat apart, the first as the bar’s accent', () => {
    const clicks = countInClicks(10, { beats: 4, seconds: 0.5 });
    expect(clicks.map((c) => c.index)).toEqual([0, 1, 2, 3]);
    expect(clicks.map((c) => c.at)).toEqual([10, 10.5, 11, 11.5]);
    expect(clicks.map((c) => c.kind)).toEqual(['bar', 'beat', 'beat', 'beat']);
  });

  it('has no clicks for no beats, and its length is the beats times a beat', () => {
    expect(countInClicks(3, { beats: 0, seconds: 0.5 })).toEqual([]);
    expect(countInDuration({ beats: 4, seconds: 0.75 })).toBe(3);
    expect(countInDuration({ beats: 3, seconds: 0.5 })).toBe(1.5);
  });
});

describe('a count-in at the metronome’s tempo', () => {
  it('is one bar of beats at the metronome’s beat length', () => {
    expect(metronomeCountIn({ bpm: 120, beatsPerBar: 4 })).toEqual({ beats: 4, seconds: 0.5 });
    const waltz = metronomeCountIn({ bpm: 90, beatsPerBar: 3 });
    expect(waltz.beats).toBe(3);
    expect(waltz.seconds).toBeCloseTo(60 / 90, 9);
  });

  it('keeps the two-beat floor Play-along has for a one-beat bar', () => {
    expect(metronomeCountIn({ bpm: 60, beatsPerBar: 1 })).toEqual({ beats: 2, seconds: 1 });
  });

  it('counts the same bar the same way Play-along does', () => {
    const bar = { start: 0, end: 2, beats: 4, measure: 0, number: 1 };
    const perf = { bars: [bar] } as Parameters<typeof countInFor>[0];
    expect(countInFor(perf, 0, 1, 'bar')).toEqual(metronomeCountIn({ bpm: 120, beatsPerBar: 4 }));
  });
});

describe('the metronome engine playing a count-in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('plays the accented click then the beat click, a beat apart, on the app-wide audio context, without starting the metronome', async () => {
    const audio = installFakeAudio(5);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new MetronomeEngine();

    const playback = await engine.countIn({ beats: 3, seconds: 0.5 });

    expect(audio.starts.map((s) => s.hz)).toEqual([
      CLICK_PITCH_HZ.bar,
      CLICK_PITCH_HZ.beat,
      CLICK_PITCH_HZ.beat,
    ]);
    const [first, second, third] = audio.starts.map((s) => s.at);
    expect(first).toBeGreaterThan(5);
    expect((second ?? 0) - (first ?? 0)).toBeCloseTo(0.5, 9);
    expect((third ?? 0) - (second ?? 0)).toBeCloseTo(0.5, 9);
    expect(playback.leadSeconds).toBeCloseTo((first ?? 0) - 5, 9);
    expect(engine.running).toBe(false);
  });

  it('can be cancelled, silencing every click that has not sounded', async () => {
    const audio = installFakeAudio(5);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new MetronomeEngine();
    const playback = await engine.countIn({ beats: 4, seconds: 0.5 });
    for (const oscillator of audio.oscillators) expect(oscillator.stop).toHaveBeenCalledTimes(1);

    audio.oscillators.forEach((oscillator) => {
      vi.mocked(oscillator.stop).mockClear();
    });
    playback.cancel();

    expect(audio.oscillators).toHaveLength(4);
    for (const oscillator of audio.oscillators) expect(oscillator.stop).toHaveBeenCalledTimes(1);
  });
});
