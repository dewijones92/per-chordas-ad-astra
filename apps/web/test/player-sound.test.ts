import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Performance } from '../src/music/performance.ts';
import { soundingPlayers } from '../src/sound/open-sounds.ts';
import { PianoPlayer } from '../src/music/player.ts';
import { followDevice } from '../src/ui/layout.ts';
import {
  deskParts,
  installFakeAudio,
  ONE_KEY_PIANO,
  PUMP_MS,
  type FakeAudio,
} from './fake-audio.ts';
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

  it('says what it is doing to whoever measures it, from its first sound until it is gone', async () => {
    const about = { sound: 'listen', pieceId: 'waltz', version: 'a.musicxml' } as const;
    const note = { pitch: 60, start: 0, end: 1, staff: 0, velocity: 80, bar: 0, grace: false };
    const player = new PianoPlayer({ ...SILENT, notes: [note] }, vi.fn(), { about });
    expect(soundingPlayers().has(player)).toBe(false);
    expect(player.output()).toBeNull();
    await player.prepare();
    expect(soundingPlayers().has(player)).toBe(true);
    const last = player.output();
    expect(last && vi.mocked(last.connect).mock.calls).toEqual([[deskParts.destination]]);
    expect(player.facts()).toMatchObject({ ...about, playing: false, voices: 0, nodes: 0 });

    const meter = { begin: vi.fn(), tick: vi.fn(), scheduled: vi.fn() };
    player.meter = meter;
    await player.play();
    audio.handle.pump?.();
    expect(meter.begin).toHaveBeenCalledOnce();
    expect(meter.tick).toHaveBeenCalledWith(PUMP_MS);
    expect(meter.scheduled).toHaveBeenCalledOnce();
    expect(meter.scheduled.mock.calls[0]?.[0]).toBeGreaterThan(0);
    expect(player.facts()).toMatchObject({ playing: true, voices: 1, nodes: 3 });
    player.dispose();
    expect(soundingPlayers().has(player)).toBe(false);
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

  it('lets go of every node of a note when the browser says that the note has ended', async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    audio = installFakeAudio(1, ONE_KEY_PIANO);
    vi.resetModules();
    const fresh = await import('../src/music/player.ts');
    const player = new fresh.PianoPlayer(SILENT, vi.fn());
    await player.prepare();
    const atRest = new Set(audio.gains);
    player.keyDown(60, 90);
    player.keyDown(84, 90);
    await vi.waitFor(() => {
      expect(audio.sources).toHaveLength(2);
    });
    const ofTheNotes = audio.gains.filter((gain) => !atRest.has(gain));
    const letGo = () =>
      ofTheNotes.filter((gain) => vi.mocked(gain.disconnect).mock.calls.length > 0).length;
    expect(ofTheNotes).toHaveLength(3);
    expect(letGo()).toBe(0);
    audio.sources[0]?.onended?.();
    expect(letGo()).toBe(1);
    audio.sources[1]?.onended?.();
    expect(letGo()).toBe(3);
    player.dispose();
  });
});
