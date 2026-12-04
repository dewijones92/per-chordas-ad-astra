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

const perfOf = (starts: readonly number[], bars: Performance['bars'] = []): Performance => ({
  title: '',
  notes: starts.map(note),
  bars,
  clicks: [],
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration: 4,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
});

const perf = perfOf([...TARGETS, 3]);
const DOWNBEAT_TARGETS = [0, ...TARGETS];
const downbeatPerf = perfOf([...DOWNBEAT_TARGETS, 3]);
const countInPerf = perfOf(
  [...DOWNBEAT_TARGETS, 3],
  [{ measure: 0, number: 1, start: 0, end: 2, beats: 4 }],
);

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

const renderRhythm = (
  player: PianoPlayer,
  onPass?: (pass: PassRecord) => void,
  anyKey = false,
  forPerf: Performance = perf,
) =>
  renderHook(() =>
    useWaitForMe({
      mode: 'rhythm',
      midiSound: false,
      midiDevice: null,
      player,
      perf: forPerf,
      lanes,
      hiddenLanes: NO_LANES,
      mutedLanes: NO_LANES,
      transpose: 0,
      anyKey,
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

it('sounds the written chord for a tap on any key and lets it go with the key, and a stray tap makes no sound', async () => {
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  const keyDown = vi.spyOn(player, 'keyDown');
  const keyUp = vi.spyOn(player, 'keyUp');
  const { result } = renderRhythm(player, undefined, true);
  await act(async () => {
    await player.play();
  });
  const stepTo = (position: number): void => {
    while (player.position() < position) {
      clock.now = Math.round((clock.now + STEP_SECONDS) * 1000) / 1000;
      act(() => {
        audio.handle.pump?.();
        result.current.advanceRhythm(player.position(), clock.now * 1000);
      });
    }
  };

  stepTo(TARGETS[0] ?? 0);
  act(() => {
    result.current.pressScreen(100);
  });
  expect(result.current.lastGrade).toBe('perfect');
  expect(keyDown).toHaveBeenCalledTimes(1);
  expect(keyDown).toHaveBeenCalledWith(60, expect.any(Number));
  act(() => {
    result.current.releaseScreen(100);
  });
  expect(keyUp).toHaveBeenCalledTimes(1);
  expect(keyUp).toHaveBeenCalledWith(60);

  stepTo(0.75);
  act(() => {
    result.current.pressScreen(101);
  });
  expect(result.current.lastGrade).toBe('wrong');
  expect(keyDown).toHaveBeenCalledTimes(1);
  act(() => {
    result.current.releaseScreen(101);
  });
  expect(keyUp).toHaveBeenCalledTimes(1);
  player.dispose();
});

it('sounds a key as itself on any key while nothing is playing', () => {
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  const keyDown = vi.spyOn(player, 'keyDown');
  const keyUp = vi.spyOn(player, 'keyUp');
  const { result } = renderRhythm(player, undefined, true);
  act(() => {
    result.current.pressScreen(100);
  });
  expect(keyDown).toHaveBeenCalledWith(100, expect.any(Number));
  act(() => {
    result.current.releaseScreen(100);
  });
  expect(keyUp).toHaveBeenCalledWith(100);
  player.dispose();
});

const roundMs = (seconds: number): number => Math.round(seconds * 1000) / 1000;

it('credits a press just before the played wrap to the first note of the next pass, not as a wrong press and then a missed note', async () => {
  const player = new PianoPlayer(downbeatPerf, vi.fn<(event: PlayerEvent) => void>());
  player.setLoop(LOOP);
  const { result } = renderRhythm(player, undefined, false, downbeatPerf);
  await act(async () => {
    await player.play();
  });

  const passEndsAt = START_AT + (LOOP.end - LOOP.start);
  let nextTarget = 0;
  let waitingForWrap = false;
  let lastPosition = 0;
  const tick = (to: number): void => {
    clock.now = roundMs(to);
    act(() => {
      audio.handle.pump?.();
      const position = player.position();
      if (position + 0.05 < lastPosition) waitingForWrap = false;
      lastPosition = position;
      result.current.advanceRhythm(position, clock.now * 1000);
      const due = DOWNBEAT_TARGETS[nextTarget];
      if (!waitingForWrap && due !== undefined && position >= due) {
        result.current.pressScreen(60);
        result.current.releaseScreen(60);
        nextTarget += 1;
      }
    });
  };

  while (clock.now < passEndsAt - 0.05) tick(clock.now + STEP_SECONDS);
  expect(nextTarget).toBe(DOWNBEAT_TARGETS.length);

  clock.now = roundMs(passEndsAt - 0.03);
  act(() => {
    audio.handle.pump?.();
    result.current.pressScreen(60);
    result.current.releaseScreen(60);
  });
  expect(['perfect', 'early']).toContain(result.current.lastGrade);
  nextTarget = 1;
  waitingForWrap = true;

  while (clock.now < passEndsAt + Math.max(...DOWNBEAT_TARGETS) + 0.1)
    tick(clock.now + STEP_SECONDS);
  const stats = result.current.rhythmStats;
  expect({
    missed: stats.missed,
    wrong: stats.wrong,
    hits: stats.perfect + stats.good,
  }).toEqual({ missed: 0, wrong: 0, hits: DOWNBEAT_TARGETS.length * 2 });
  player.dispose();
});

it('credits a press just before the count-in ends to the first note of the pass', async () => {
  const player = new PianoPlayer(countInPerf, vi.fn<(event: PlayerEvent) => void>());
  player.setCountIn('bar');
  const { result } = renderRhythm(player, undefined, false, countInPerf);
  await act(async () => {
    await player.play();
  });

  const startsAt = FIRST_PLAY_AT + 2 + 0.06;
  clock.now = roundMs(startsAt - 0.03);
  act(() => {
    audio.handle.pump?.();
    result.current.pressScreen(60);
    result.current.releaseScreen(60);
  });
  expect(['perfect', 'early']).toContain(result.current.lastGrade);

  let nextTarget = 1;
  while (clock.now < startsAt + Math.max(...DOWNBEAT_TARGETS) + 0.1) {
    clock.now = roundMs(clock.now + STEP_SECONDS);
    act(() => {
      audio.handle.pump?.();
      const position = player.position();
      result.current.advanceRhythm(position, clock.now * 1000);
      const due = DOWNBEAT_TARGETS[nextTarget];
      if (due !== undefined && position >= due) {
        result.current.pressScreen(60);
        result.current.releaseScreen(60);
        nextTarget += 1;
      }
    });
  }
  const stats = result.current.rhythmStats;
  expect({
    missed: stats.missed,
    wrong: stats.wrong,
    hits: stats.perfect + stats.good,
  }).toEqual({ missed: 0, wrong: 0, hits: DOWNBEAT_TARGETS.length });
  player.dispose();
});
