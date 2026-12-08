import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickGapSilent, gapAnchorBar } from '../src/music/gap-click.ts';
import type { PerfBar, PerfClick, Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const FIRST_PLAY_AT = 1;
const FIRST_SONG_AT = FIRST_PLAY_AT + 0.06;
const STEP_SECONDS = 0.025;
const CLICK_HZ = [1760, 1175, 784];
const BARS = 6;
const BEYOND_THE_LOOP = 100;

const barOf = (index: number): PerfBar => ({
  measure: index,
  number: index + 1,
  start: index,
  end: index + 1,
  beats: 2,
});

const clickOf = (index: number, half: boolean): PerfClick => ({
  start: index + (half ? 0.5 : 0),
  end: index + (half ? 0.55 : 0.05),
  kind: half ? 'beat' : 'bar',
  groove: 'rock',
  beat: half ? 1 : 0,
  at: 0,
  compound: false,
  beatSeconds: 0.5,
});

const perf: Performance = {
  title: '',
  notes: [],
  bars: Array.from({ length: BARS }, (_, i) => barOf(i)),
  clicks: Array.from({ length: BARS }, (_, i) => [clickOf(i, false), clickOf(i, true)]).flat(),
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration: BARS,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
};

describe('which bar a click counts from, and whether it is silent', () => {
  const gap = { enabled: true, play: 1, mute: 1 };

  it('counts from the first bar of the loop when looping, and from where Play started otherwise', () => {
    expect(gapAnchorBar(perf, { start: 2, end: 5 }, 3.5)).toBe(2);
    expect(gapAnchorBar(perf, { start: 2.5, end: 5 }, 0)).toBe(2);
    expect(gapAnchorBar(perf, null, 3.5)).toBe(3);
    expect(gapAnchorBar(perf, null, 0)).toBe(0);
  });

  it('is silent on the bars after the ones that play, counted from the anchor', () => {
    const silentFrom = (anchor: number) =>
      perf.clicks.filter((c) => c.kind === 'bar').map((c) => clickGapSilent(perf, c, gap, anchor));
    expect(silentFrom(0)).toEqual([false, true, false, true, false, true]);
    expect(silentFrom(1)).toEqual([true, false, true, false, true, false]);
    expect(silentFrom(3)).toEqual([true, false, true, false, true, false]);
  });

  it('gives every click in a bar the same answer', () => {
    const bar1 = perf.clicks.filter((c) => c.start >= 1 && c.start < 2);
    expect(bar1).toHaveLength(2);
    expect(bar1.map((c) => clickGapSilent(perf, c, gap, 0))).toEqual([true, true]);
  });

  it('is never silent while the gap is off', () => {
    const off = { ...gap, enabled: false };
    expect(perf.clicks.some((c) => clickGapSilent(perf, c, off, 0))).toBe(false);
  });
});

describe('the click in the play-along player', () => {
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

  const clicksHeard = () => audio.starts.filter((s) => CLICK_HZ.includes(s.hz)).map((s) => s.at);

  const expectClicks = (expected: number[]) => {
    const heard = clicksHeard();
    expect(heard).toHaveLength(expected.length);
    expected.forEach((at, i) => {
      expect(heard[i]).toBeCloseTo(at, 3);
    });
  };

  const newPlayer = () => {
    const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
    player.setClick(true, 1, false);
    return player;
  };

  const gapLogs = () =>
    vi
      .mocked(console.info)
      .mock.calls.filter(([message]) => String(message).startsWith('dewidebug gap click'))
      .map(([message, detail]) => `${String(message)} ${String((detail as { bar: number }).bar)}`);

  it('plays every click while the gap is off', async () => {
    const player = newPlayer();
    await player.play();
    runUntil(FIRST_PLAY_AT + 2.8);
    expectClicks([0, 0.5, 1, 1.5, 2, 2.5].map((song) => FIRST_SONG_AT + song));
    player.dispose();
  });

  it('goes quiet for the silent bars, counting from the bar Play started at, and says so only when it changes', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const player = newPlayer();
    player.setClickGap({ enabled: true, play: 1, mute: 1 });
    await player.play();
    runUntil(FIRST_PLAY_AT + 7);
    expectClicks([0, 0.5, 2, 2.5, 4, 4.5].map((song) => FIRST_SONG_AT + song));
    expect(gapLogs()).toEqual([
      'dewidebug gap click silent from bar 2',
      'dewidebug gap click sounding from bar 3',
      'dewidebug gap click silent from bar 4',
      'dewidebug gap click sounding from bar 5',
      'dewidebug gap click silent from bar 6',
    ]);
    player.dispose();
  });

  it('counts from the first bar of the loop, not from the bar Play started in', async () => {
    const player = newPlayer();
    player.setClickGap({ enabled: true, play: 1, mute: 1 });
    player.setLoop({ start: 2, end: 5 });
    player.seek(3);
    await player.play();
    runUntil(FIRST_PLAY_AT + 4.7);
    expectClicks([1, 1.5, 2, 2.5, 4, 4.5].map((song) => FIRST_SONG_AT + song));
    player.dispose();
  });

  it('counts again from the bar it is moved to', async () => {
    const player = newPlayer();
    player.setClickGap({ enabled: true, play: 1, mute: 1 });
    await player.play();
    runUntil(FIRST_PLAY_AT + 1);
    player.seek(3);
    runUntil(FIRST_PLAY_AT + 5);
    expectClicks([FIRST_SONG_AT, FIRST_SONG_AT + 0.5, 2.06, 2.56, 4.06, 4.56]);
    player.dispose();
  });

  it('keeps its place when the notes it plays are changed while it runs', async () => {
    const player = newPlayer();
    player.setClickGap({ enabled: true, play: 1, mute: 1 });
    await player.play();
    runUntil(FIRST_PLAY_AT + 1.2);
    player.setInclude(() => true);
    runUntil(FIRST_PLAY_AT + 3.5);
    expectClicks([FIRST_SONG_AT, FIRST_SONG_AT + 0.5, 3.12, 3.62]);
    player.dispose();
  });

  it('does not schedule the first click of the next pass when Wait for me holds the music at the loop start', async () => {
    const loop = { start: 2, end: 4 };
    let limit: number | null = BEYOND_THE_LOOP;
    const player = newPlayer();
    player.setLoop(loop);
    player.setGate({
      limit: () => limit,
      wrapped: (_ended, next) => {
        limit = next.start;
      },
      looped: () => undefined,
      held: () => undefined,
      ended: () => undefined,
    });
    await player.play();
    runUntil(FIRST_PLAY_AT + 2.3);

    expect(player.held).toBe(true);
    expectClicks([0, 0.5, 1, 1.5].map((song) => FIRST_SONG_AT + song));
    player.dispose();
  });

  it('always sounds the count-in, whichever bar the gap would call silent', async () => {
    const player = newPlayer();
    player.setCountIn('bar');
    player.setClickGap({ enabled: true, play: 1, mute: 1 });
    await player.play();
    runUntil(FIRST_PLAY_AT + 8.5);
    expectClicks([0, 0.5, 1, 1.5, 3, 3.5, 5, 5.5].map((offset) => FIRST_SONG_AT + offset));
    player.dispose();
  });
});
