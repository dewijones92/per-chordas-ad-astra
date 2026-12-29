import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Performance } from '../src/music/performance.ts';
import { PianoPlayer } from '../src/music/player.ts';
import { followDevice } from '../src/ui/layout.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';
import { fakeScreen, type FakeScreen } from './support/screen.ts';

const SILENT: Performance = {
  title: '',
  notes: [],
  bars: [],
  clicks: [],
  staves: [],
  duration: 3,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
};

describe('the sound of the play-along', () => {
  let audio: FakeAudio;

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    audio = installFakeAudio(1);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each<[string, FakeScreen, AudioContextLatencyCategory]>([
    ['a phone', { width: 390, height: 844, coarse: true }, 'balanced'],
    ['a tablet', { width: 820, height: 1180, coarse: true }, 'balanced'],
    ['a laptop', { width: 1440, height: 900 }, 'interactive'],
  ])('asks %s for the right room to work ahead', async (_device, screen, wanted) => {
    fakeScreen(screen);
    const stopFollowing = followDevice();
    const player = new PianoPlayer(SILENT, vi.fn());
    await player.prepare();
    expect(audio.opened).toEqual([{ latencyHint: wanted }]);
    player.dispose();
    stopFollowing();
  });

  it('fades the keys you hold when they are silenced, and never cuts them off', async () => {
    const player = new PianoPlayer(SILENT, vi.fn());
    player.keyDown(60, 90);
    await vi.waitFor(() => {
      expect(audio.oscillators).toHaveLength(1);
    });
    audio.clock.now = 2;
    player.setLiveSound(false);
    const stops = vi.mocked(audio.oscillators[0]!.stop).mock.calls;
    expect(stops).toHaveLength(1);
    expect(stops[0]?.[0]).toBeCloseTo(2.06, 9);
    const ramps = audio.gains.flatMap((g) => vi.mocked(g.gain.linearRampToValueAtTime).mock.calls);
    const silentAt = ramps.filter(([level]) => level === 0).map(([, at]) => at);
    expect(silentAt).toHaveLength(1);
    expect(silentAt[0]).toBeCloseTo(2.06, 9);
    player.dispose();
  });
});
