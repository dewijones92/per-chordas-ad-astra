import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetronomeEngine } from '../src/metronome/engine.ts';
import { DRONE_RAMP_SECONDS } from '../src/tuner/drone.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const NOW = 10;

const rampsOf = (audio: FakeAudio, which: number) => {
  const gain = audio.gains[which]?.gain;
  if (!gain) throw new Error(`there is no gain ${String(which)}`);
  return vi.mocked(gain.linearRampToValueAtTime).mock.calls;
};

describe('the tuner drone on the app-wide audio context', () => {
  let audio: FakeAudio;
  let engine: MetronomeEngine;

  beforeEach(() => {
    audio = installFakeAudio(NOW);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    engine = new MetronomeEngine();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds the pitch as one soft triangle tone and leaves the metronome stopped', async () => {
    await engine.setDrone(110);

    expect(audio.oscillators).toHaveLength(1);
    expect(audio.oscillators[0]?.type).toBe('triangle');
    expect(audio.oscillators[0]?.frequency.value).toBe(110);
    expect(audio.starts).toHaveLength(1);
    expect(audio.starts[0]?.at).toBeGreaterThanOrEqual(NOW);
    expect(engine.running).toBe(false);
  });

  it('fades in from silence instead of switching on, to a level well under full', async () => {
    await engine.setDrone(110);

    const gain = audio.gains[0]?.gain;
    expect(gain?.setValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
    const ramp = rampsOf(audio, 0)[0];
    expect(ramp?.[0]).toBeGreaterThan(0.02);
    expect(ramp?.[0]).toBeLessThanOrEqual(0.25);
    expect((ramp?.[1] ?? 0) - (audio.starts[0]?.at ?? 0)).toBeCloseTo(DRONE_RAMP_SECONDS, 6);
    expect(DRONE_RAMP_SECONDS).toBeGreaterThanOrEqual(0.03);
  });

  it('fades out and stops the oscillator after the fade, never at once, when released', async () => {
    await engine.setDrone(110);
    await engine.setDrone(null);

    const ramps = rampsOf(audio, 0);
    expect(ramps).toHaveLength(2);
    const [silence, endsAt] = ramps[1] ?? [];
    expect(silence).toBe(0);
    expect(endsAt).toBeGreaterThanOrEqual(NOW + DRONE_RAMP_SECONDS);
    const stops = vi.mocked(audio.oscillators[0]?.stop ?? vi.fn()).mock.calls;
    expect(stops).toHaveLength(1);
    expect(stops[0]?.[0]).toBeGreaterThanOrEqual(endsAt ?? Number.POSITIVE_INFINITY);
  });

  it('switches by fading the old tone out while the new one fades in', async () => {
    await engine.setDrone(110);
    await engine.setDrone(146.83);

    expect(audio.oscillators.map((o) => o.frequency.value)).toEqual([110, 146.83]);
    expect(audio.starts).toHaveLength(2);
    expect(rampsOf(audio, 0)[1]?.[0]).toBe(0);
    expect(rampsOf(audio, 1)).toHaveLength(1);
    expect(vi.mocked(audio.oscillators[0]?.stop ?? vi.fn()).mock.calls).toHaveLength(1);
    expect(vi.mocked(audio.oscillators[1]?.stop ?? vi.fn()).mock.calls).toHaveLength(0);
  });

  it('holding the same pitch again does not start a second tone', async () => {
    await engine.setDrone(110);
    await engine.setDrone(110);
    expect(audio.oscillators).toHaveLength(1);
  });

  it('releasing when nothing is held does nothing', async () => {
    await engine.setDrone(null);
    expect(audio.oscillators).toHaveLength(0);
    expect(audio.gains).toHaveLength(0);
  });

  it('never starts a tone whose start was overtaken by a release', async () => {
    const asked = engine.setDrone(110);
    const released = engine.setDrone(null);
    await Promise.all([asked, released]);
    expect(audio.oscillators).toHaveLength(0);
  });

  it('does not touch a running metronome when a drone starts and stops', async () => {
    await engine.start({
      bpm: 120,
      beatsPerBar: 4,
      subdivision: 1,
      accentFirstBeat: true,
      trainer: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 160 },
      sound: 'click',
      groove: 'rock',
      gap: { enabled: false, play: 2, mute: 2 },
    });
    await engine.setDrone(110);
    await engine.setDrone(null);
    expect(engine.running).toBe(true);
    engine.stop();
  });
});
