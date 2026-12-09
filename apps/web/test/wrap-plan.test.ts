import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PerfClick, PerfNote, Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import type { Loop } from '../src/music/transport.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const FIRST_PLAY_AT = 1;
const STEP_SECONDS = 0.025;
const FIRST_WRAP_AT = 3.06;
const HALF_SPEED_WRAP_AT = 5.06;
const LOOP: Loop = { start: 0, end: 2 };
const NEXT_LOOP: Loop = { start: 1, end: 3 };

const note = (start: number): PerfNote => ({
  pitch: 60,
  start,
  end: start + 0.2,
  bar: 0,
  velocity: 90,
  staff: 0,
  grace: false,
});

const click = (start: number, beat: number): PerfClick => ({
  start,
  end: start + 0.05,
  kind: 'beat',
  groove: 'rock',
  beat,
  at: 0,
  compound: false,
  beatSeconds: 0.5,
});

const perf: Performance = {
  title: '',
  notes: [0.5, 1, 1.5, 3].map(note),
  bars: [],
  clicks: [0, 0.5, 1, 1.5, 2, 2.5, 3].map((start, beat) => click(start, beat)),
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration: 4,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
};

let audio: FakeAudio;

beforeEach(() => {
  audio = installFakeAudio(FIRST_PLAY_AT);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function runUntil(time: number): void {
  while (audio.clock.now < time) {
    audio.clock.now = Math.round((audio.clock.now + STEP_SECONDS) * 1000) / 1000;
    audio.handle.pump?.();
  }
}

it('asks the planner once per wrap even when the notes and the click both reach it, and keeps the pass it chose', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const passes = vi.fn<(speed: number, loop: Loop) => void>();
  const planner = vi.fn((_ctx: number, speed: number, loop: Loop) =>
    loop.start === 0 ? { speed: 0.5, loop: NEXT_LOOP } : { speed, loop },
  );
  const player = new PianoPlayer(perf, onEvent);
  player.setLoop(LOOP);
  player.setPassListener(passes);
  player.setWrapPlanner(planner);
  await player.play();

  runUntil(FIRST_WRAP_AT - 0.5);
  expect(player.speedNow()).toBe(1);

  runUntil(FIRST_WRAP_AT + 0.14);
  expect(planner).toHaveBeenCalledTimes(1);
  expect(planner.mock.calls[0]?.[0]).toBeCloseTo(FIRST_WRAP_AT, 3);
  expect(planner.mock.calls[0]?.slice(1)).toEqual([1, LOOP]);
  expect(player.speedNow()).toBe(0.5);
  expect(player.position()).toBeGreaterThanOrEqual(1);
  expect(player.position()).toBeLessThan(1.2);
  expect(onEvent.mock.calls.filter(([event]) => event.kind === 'loop')).toHaveLength(1);
  expect(passes.mock.calls).toEqual([[1, LOOP]]);

  player.setLoop(NEXT_LOOP);

  runUntil(FIRST_WRAP_AT + 4.1);
  expect(planner).toHaveBeenCalledTimes(2);
  expect(planner.mock.calls[1]?.[0]).toBeCloseTo(FIRST_WRAP_AT + 4, 3);
  expect(planner.mock.calls[1]?.slice(1)).toEqual([0.5, NEXT_LOOP]);
  expect(onEvent.mock.calls.filter(([event]) => event.kind === 'loop')).toHaveLength(2);
  expect(passes.mock.calls).toEqual([
    [1, LOOP],
    [0.5, NEXT_LOOP],
  ]);
  player.dispose();
});

it('tells the gate which loop ended and which loop the next pass plays, when the wrap is scheduled and when it is played', async () => {
  const wrapped = vi.fn<(ended: Loop, next: Loop) => void>();
  const looped = vi.fn<(ended: Loop, next: Loop) => void>();
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  player.setLoop(LOOP);
  player.setWrapPlanner((_ctx, speed, loop) => ({
    speed,
    loop: loop.start === 0 ? NEXT_LOOP : loop,
  }));
  player.setGate({
    limit: () => null,
    wrapped,
    looped,
    held: () => undefined,
    ended: () => undefined,
  });
  await player.play();

  runUntil(FIRST_WRAP_AT - 0.5);
  expect(wrapped).not.toHaveBeenCalled();
  expect(looped).not.toHaveBeenCalled();

  runUntil(FIRST_WRAP_AT + 0.14);
  expect(wrapped.mock.calls).toEqual([[LOOP, NEXT_LOOP]]);
  expect(looped.mock.calls).toEqual([[LOOP, NEXT_LOOP]]);
  player.dispose();
});

it('ramps at the wrap as before when no planner is set', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const player = new PianoPlayer(perf, onEvent);
  player.setSpeed(0.5);
  player.setLoop(LOOP);
  player.setRamp({ step: 0.5, target: 1, mode: 'relative' });
  await player.play();

  runUntil(HALF_SPEED_WRAP_AT + 0.14);
  expect(player.speedNow()).toBe(0.75);
  expect(player.position()).toBeLessThan(1);
  player.dispose();
});

it('still holds for Wait for me after a pause cut a scheduled wrap short', async () => {
  let limit: number | null = null;
  const wrapped = vi.fn<(ended: Loop, next: Loop) => void>();
  const held = vi.fn<(at: number) => void>();
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  player.setLoop(LOOP);
  player.setGate({
    limit: () => limit,
    wrapped,
    looped: () => undefined,
    held,
    ended: () => undefined,
  });
  await player.play();

  runUntil(FIRST_WRAP_AT - 0.1);
  expect(wrapped).toHaveBeenCalledTimes(1);
  player.pause();
  expect(player.held).toBe(false);

  player.setLoop(null);
  player.seek(0);
  limit = 0.5;
  await player.play();
  runUntil(audio.clock.now + 1);
  expect(player.held).toBe(true);
  expect(held).toHaveBeenCalledTimes(1);
  player.dispose();
});

it('does not climb a ramp step for a wrap that a pause cut short', async () => {
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  player.setSpeed(0.5);
  player.setLoop(LOOP);
  player.setRamp({ step: 0.5, target: 1, mode: 'relative' });
  await player.play();

  runUntil(HALF_SPEED_WRAP_AT - 0.1);
  player.pause();
  expect(player.speed).toBe(0.5);

  await player.play();
  runUntil(audio.clock.now + 0.5);
  expect(player.speed).toBe(0.75);
  player.dispose();
});

it('reports a whole pass with the loop that ended even when the loop is changed before the pump delivers it', async () => {
  const passes = vi.fn<(speed: number, loop: Loop) => void>();
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  player.setLoop(LOOP);
  player.setPassListener(passes);
  await player.play();

  runUntil(FIRST_WRAP_AT - 0.1);
  audio.clock.now = FIRST_WRAP_AT + 0.02;
  player.setLoop(NEXT_LOOP);
  expect(passes).not.toHaveBeenCalled();

  audio.handle.pump?.();
  expect(passes.mock.calls).toEqual([[1, LOOP]]);
  player.dispose();
});

it('falls back to the ramp when the planner declines to decide', async () => {
  const onEvent = vi.fn<(event: PlayerEvent) => void>();
  const planner = vi.fn(() => null);
  const player = new PianoPlayer(perf, onEvent);
  player.setSpeed(0.5);
  player.setLoop(LOOP);
  player.setRamp({ step: 0.5, target: 1, mode: 'relative' });
  player.setWrapPlanner(planner);
  await player.play();

  runUntil(HALF_SPEED_WRAP_AT + 0.14);
  expect(planner).toHaveBeenCalled();
  expect(player.speedNow()).toBe(0.75);
  player.dispose();
});

it.each([
  [
    'a pause',
    (player: PianoPlayer) => {
      player.pause();
    },
  ],
  [
    'a loop change',
    (player: PianoPlayer) => {
      player.setLoop(NEXT_LOOP);
    },
  ],
  [
    'a seek',
    (player: PianoPlayer) => {
      player.seek(0);
    },
  ],
  [
    'a speed change',
    (player: PianoPlayer) => {
      player.setSpeed(0.5);
    },
  ],
])(
  'does not lose a wrap that was played a moment before %s, before the pump had seen it',
  async (_name, act) => {
    const onEvent = vi.fn<(event: PlayerEvent) => void>();
    const looped = vi.fn<(ended: Loop, next: Loop) => void>();
    const player = new PianoPlayer(perf, onEvent);
    player.setLoop(LOOP);
    player.setGate({
      limit: () => null,
      wrapped: () => undefined,
      looped,
      held: () => undefined,
      ended: () => undefined,
    });
    await player.play();

    runUntil(FIRST_WRAP_AT - 0.1);
    audio.clock.now = FIRST_WRAP_AT + 0.02;
    act(player);

    expect(onEvent.mock.calls.filter(([event]) => event.kind === 'loop')).toHaveLength(1);
    expect(looped).toHaveBeenCalledTimes(1);
    player.dispose();
  },
);

it('credits the whole pass that ended a moment before a pause, before the pump had seen it', async () => {
  const passes = vi.fn<(speed: number, loop: Loop) => void>();
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
  player.setLoop(LOOP);
  player.setPassListener(passes);
  await player.play();

  runUntil(FIRST_WRAP_AT - 0.1);
  audio.clock.now = FIRST_WRAP_AT + 0.02;
  player.pause();

  expect(passes.mock.calls).toEqual([[1, LOOP]]);
  player.dispose();
});
