import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import type { Take } from '../src/music/take.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const FIRST_PLAY_AT = 1;
const FIRST_SONG_AT = FIRST_PLAY_AT + 0.06;
const STEP_SECONDS = 0.025;
const BARS = 8;

const perf: Performance = {
  title: '',
  notes: [],
  bars: Array.from({ length: BARS }, (_, i) => ({
    measure: i,
    number: i + 1,
    start: i,
    end: i + 1,
    beats: 2,
  })),
  clicks: [],
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration: BARS,
  lowest: 48,
  highest: 84,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
};

const hzOf = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

const take: Take = {
  notes: [
    { pitch: 60, velocity: 80, start: 1.5, end: 1.9 },
    { pitch: 64, velocity: 80, start: 2, end: 2.4 },
    { pitch: 67, velocity: 80, start: 2.5, end: 2.9 },
  ],
  from: 1,
  to: 3,
  speed: 1,
  loop: null,
  transpose: 0,
};

describe('a take played back', () => {
  let audio: FakeAudio;

  beforeEach(() => {
    audio = installFakeAudio(FIRST_PLAY_AT);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const runUntil = (time: number) => {
    while (audio.clock.now < time) {
      audio.clock.now = Math.round((audio.clock.now + STEP_SECONDS) * 1000) / 1000;
      audio.handle.pump?.();
    }
  };

  const newPlayer = () => new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());

  const heard = () => audio.starts.map((s) => ({ hz: s.hz, at: s.at }));

  it('plays each take note at its own time, counted from where the take began', async () => {
    const player = newPlayer();
    await player.replayTake(take);
    runUntil(FIRST_PLAY_AT + 3);
    const got = heard();
    expect(got.map((s) => s.hz)).toEqual([60, 64, 67].map(hzOf));
    [0.5, 1, 1.5].forEach((offset, i) => {
      expect(got[i]?.at).toBeCloseTo(FIRST_SONG_AT + offset, 3);
    });
    player.dispose();
  });

  it('stretches the gaps when the song is played slower than it was recorded', async () => {
    const player = newPlayer();
    player.setSpeed(0.5);
    await player.replayTake(take);
    runUntil(FIRST_PLAY_AT + 6);
    const got = heard();
    expect(got.map((s) => s.hz)).toEqual([60, 64, 67].map(hzOf));
    [0.5, 1, 1.5].forEach((offset, i) => {
      expect(got[i]?.at).toBeCloseTo(FIRST_SONG_AT + offset / 0.5, 3);
    });
    player.dispose();
  });

  it('sounds the pitches that were played, whatever transpose the player is set to now', async () => {
    const player = newPlayer();
    player.setTranspose(3);
    await player.replayTake(take);
    runUntil(FIRST_PLAY_AT + 3);
    expect(heard().map((s) => s.hz)).toEqual([60, 64, 67].map(hzOf));
    player.dispose();
  });

  it('stops sounding take notes when paused, and a normal Play after that plays none', async () => {
    const player = newPlayer();
    await player.replayTake(take);
    runUntil(FIRST_PLAY_AT + 0.7);
    expect(heard()).toHaveLength(1);
    player.pause();
    runUntil(FIRST_PLAY_AT + 3);
    expect(heard()).toHaveLength(1);
    player.seek(0);
    await player.play();
    runUntil(audio.clock.now + 4);
    expect(heard()).toHaveLength(1);
    player.dispose();
  });
});
