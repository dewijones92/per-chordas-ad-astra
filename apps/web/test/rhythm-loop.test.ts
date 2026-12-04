import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Lanes } from '../src/music/hands.ts';
import type { PerfNote, Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import { useWaitForMe } from '../src/music/use-wait-for-me.ts';

const PUMP_MS = 25;
const STEP_SECONDS = 0.025;
const FIRST_PLAY_AT = 1;
const START_AT = 1.06;
const LOOP = { start: 0, end: 2 };
const TARGETS = [0.5, 1, 1.5];
const NO_LANES: number[] = [];

const clock = { now: FIRST_PLAY_AT };

const note = (start: number): PerfNote => ({
  pitch: 60,
  start,
  end: start + 0.2,
  bar: 0,
  velocity: 90,
  staff: 0,
  grace: false,
});

const perf: Performance = {
  title: '',
  notes: [...TARGETS, 3].map(note),
  bars: [],
  clicks: [],
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration: 4,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
};

const lanes: Lanes = {
  byHand: false,
  lanes: [{ index: 0, part: 0, name: 'Piano', role: 'single', label: 'Piano' }],
  laneOf: () => 0,
};

let pump: (() => void) | null = null;

beforeEach(() => {
  clock.now = FIRST_PLAY_AT;
  pump = null;
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      get currentTime() {
        return clock.now;
      }
      createOscillator = () => ({
        connect: vi.fn(),
        frequency: { value: 0 },
        start: vi.fn(),
        stop: vi.fn(),
      });
      createGain = () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        gain: {
          value: 0,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
        },
      });
      close = vi.fn();
    },
  );
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no samples')));
  const realSetInterval = window.setInterval.bind(window);
  vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    if (ms !== PUMP_MS) return realSetInterval(fn, ms);
    pump = fn;
    return 1;
  }) as typeof window.setInterval);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('grades the second pass of a Rhythm loop like the first: the cursor re-arms when playback really wraps, not when the wrap is scheduled', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const player = new PianoPlayer(perf, onEvent);
  player.setLoop(LOOP);
  const { result } = renderHook(() =>
    useWaitForMe({
      mode: 'rhythm',
      midiSound: false,
      midiDevice: null,
      player,
      perf,
      lanes,
      hiddenLanes: NO_LANES,
      mutedLanes: NO_LANES,
      transpose: 0,
      loopStart: LOOP.start,
      playing: true,
    }),
  );
  await act(async () => {
    await player.play();
  });
  expect(pump).not.toBeNull();

  let lastPosition = 0;
  let nextTarget = 0;
  const step = (): void => {
    clock.now = Math.round((clock.now + STEP_SECONDS) * 1000) / 1000;
    act(() => {
      pump?.();
      const position = player.position();
      if (position + 0.05 < lastPosition) nextTarget = 0;
      lastPosition = position;
      result.current.advanceRhythm(position, clock.now * 1000);
      const due = TARGETS[nextTarget];
      if (due !== undefined && position >= due) {
        result.current.pressScreen(60);
        result.current.releaseScreen(60);
        nextTarget += 1;
      }
    });
  };

  const passEndsAt = START_AT + (LOOP.end - LOOP.start);
  while (clock.now < passEndsAt + 0.05) step();
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'loop' }));
  expect(player.position()).toBeLessThan(0.5);
  const firstPass = result.current.rhythmStats;
  expect(firstPass.perfect + firstPass.good).toBe(TARGETS.length);

  while (clock.now < passEndsAt + Math.max(...TARGETS) + 0.1) step();
  const stats = result.current.rhythmStats;
  expect({
    missed: stats.missed,
    wrong: stats.wrong,
    hits: stats.perfect + stats.good,
  }).toEqual({ missed: 0, wrong: 0, hits: TARGETS.length * 2 });
  player.dispose();
});
