import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Lanes } from '../src/music/hands.ts';
import type { PassRecord } from '../src/music/pass-record.ts';
import type { PerfNote, Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import { useWaitForMe } from '../src/music/use-wait-for-me.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const STEP_SECONDS = 0.025;
const FIRST_PLAY_AT = 1;
const START_AT = 1.06;
const LOOP = { start: 0, end: 2 };
const TARGETS = [0.5, 1, 1.5];
const NO_LANES: number[] = [];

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

let audio: FakeAudio;
let clock: FakeAudio['clock'];

beforeEach(() => {
  audio = installFakeAudio(FIRST_PLAY_AT);
  clock = audio.clock;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const renderRhythm = (player: PianoPlayer, onPass?: (pass: PassRecord) => void) =>
  renderHook(() =>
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
      loop: LOOP,
      ...(onPass ? { onPass } : {}),
      playing: true,
    }),
  );

it('grades the second pass of a Rhythm loop like the first: the cursor re-arms when playback really wraps, not when the wrap is scheduled', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const player = new PianoPlayer(perf, onEvent);
  player.setLoop(LOOP);
  const { result } = renderRhythm(player);
  await act(async () => {
    await player.play();
  });
  expect(audio.handle.pump).not.toBeNull();

  let lastPosition = 0;
  let nextTarget = 0;
  const step = (): void => {
    clock.now = Math.round((clock.now + STEP_SECONDS) * 1000) / 1000;
    act(() => {
      audio.handle.pump?.();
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

it('settles a wrap the pump has not noticed yet before judging a press, so the first chord of the next pass is graded against the next pass', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const onPass = vi.fn<(pass: PassRecord) => void>();
  const player = new PianoPlayer(perf, onEvent);
  player.setLoop(LOOP);
  const { result } = renderRhythm(player, onPass);
  await act(async () => {
    await player.play();
  });

  const passEndsAt = START_AT + (LOOP.end - LOOP.start);
  let nextTarget = 0;
  while (clock.now < passEndsAt - 0.02) {
    clock.now = Math.round((clock.now + STEP_SECONDS) * 1000) / 1000;
    act(() => {
      audio.handle.pump?.();
      const position = player.position();
      result.current.advanceRhythm(position, clock.now * 1000);
      const due = TARGETS[nextTarget];
      if (due !== undefined && position >= due) {
        result.current.pressScreen(60);
        result.current.releaseScreen(60);
        nextTarget += 1;
      }
    });
  }
  expect(nextTarget).toBe(TARGETS.length);
  expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'loop' }));
  expect(onPass).not.toHaveBeenCalled();

  clock.now = passEndsAt + (TARGETS[0] ?? 0);
  expect(player.position()).toBeCloseTo(TARGETS[0] ?? 0, 6);
  act(() => {
    result.current.pressScreen(60);
    result.current.releaseScreen(60);
  });

  expect(result.current.lastGrade).toBe('perfect');
  const stats = result.current.rhythmStats;
  expect({
    missed: stats.missed,
    wrong: stats.wrong,
    hits: stats.perfect + stats.good,
  }).toEqual({ missed: 0, wrong: 0, hits: TARGETS.length + 1 });
  expect(onPass).toHaveBeenCalledTimes(1);
  const closed = onPass.mock.calls[0]?.[0];
  expect(closed?.ended).toBe('wrap');
  expect(closed?.judgements).toHaveLength(TARGETS.length);
  expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'loop' }));

  act(() => {
    audio.handle.pump?.();
  });
  expect(onPass).toHaveBeenCalledTimes(1);
  expect(onEvent.mock.calls.filter(([event]) => event.kind === 'loop')).toHaveLength(1);
  player.dispose();
});
