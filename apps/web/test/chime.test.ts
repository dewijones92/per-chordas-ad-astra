import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHIME_GAP_SECONDS, CLICK_PITCH_HZ, playChime } from '../src/metronome/click.ts';
import { MetronomeEngine } from '../src/metronome/engine.ts';
import { installFakeAudio } from './fake-audio.ts';

describe('the time’s-up chime', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is three rising clicks from the metronome’s own click sound, so it is never mistaken for a beat', () => {
    const audio = installFakeAudio(10);
    playChime(new AudioContext(), {} as AudioNode, 10);
    expect(audio.starts.map((s) => s.hz)).toEqual([
      CLICK_PITCH_HZ.sub,
      CLICK_PITCH_HZ.beat,
      CLICK_PITCH_HZ.bar,
    ]);
    expect(audio.starts.map((s) => s.at)).toEqual([
      10,
      10 + CHIME_GAP_SECONDS,
      10 + 2 * CHIME_GAP_SECONDS,
    ]);
    expect(CLICK_PITCH_HZ.sub).toBeLessThan(CLICK_PITCH_HZ.beat);
    expect(CLICK_PITCH_HZ.beat).toBeLessThan(CLICK_PITCH_HZ.bar);
  });

  it('plays from the metronome engine, which makes its own audio on first use', async () => {
    const audio = installFakeAudio(5);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new MetronomeEngine();
    await engine.chime();
    expect(audio.starts).toHaveLength(3);
    expect(audio.starts[0]?.at).toBeGreaterThan(5);
    await engine.unlock();
    await engine.chime();
    expect(audio.starts).toHaveLength(6);
    expect(engine.running).toBe(false);
  });
});
