import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CleanGate,
  type CleanDecision,
  type CleanSettings,
  type SettledPass,
} from '../src/music/clean-gate.ts';
import type { Lanes } from '../src/music/hands.ts';
import type { PerfNote, Performance } from '../src/music/performance.ts';
import { PianoPlayer, type PlayerEvent } from '../src/music/player.ts';
import type { Loop, Ramp } from '../src/music/transport.ts';
import { useWaitForMe } from '../src/music/use-wait-for-me.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const STEP_SECONDS = 0.025;
const FIRST_PLAY_AT = 1;
const LOOP: Loop = { start: 0, end: 2 };
const TARGETS = [0.5, 1, 1.5];
const NO_LANES: number[] = [];
const SETTINGS: CleanSettings = { accuracy: 0.9, runs: 1, miss: 'hold' };
const RAMP: Ramp = { step: 0.1, target: 1, mode: 'fixed' };
const SECOND_WRAP_UNHELD = 9.06;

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

beforeEach(() => {
  audio = installFakeAudio(FIRST_PLAY_AT);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('holds after a pass nobody played, does not raise the best for it, then advances after a clean pass and credits it', async () => {
  const gate = new CleanGate();
  const decisions: (CleanDecision | null)[] = [];
  const settled: SettledPass[] = [];
  const player = new PianoPlayer(perf, vi.fn<(event: PlayerEvent) => void>());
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
      loop: LOOP,
      onPass: (pass) => {
        gate.settle(pass, SETTINGS);
      },
      playing: true,
    }),
  );
  player.setSpeed(0.5);
  player.setLoop(LOOP);
  player.setRamp(RAMP);
  player.setWrapPlanner((_wrapAt, speed, loop) => {
    const decision = gate.plan(speed, RAMP, loop, result.current.rhythmProbe, SETTINGS);
    decisions.push(decision);
    return decision ? { speed: decision.to, loop } : null;
  });
  player.setPassListener(() => {
    settled.push(gate.takeSettled());
  });
  await act(async () => {
    await player.play();
  });

  let lastPosition = 0;
  let nextTarget = 0;
  let wraps = 0;
  const step = (): void => {
    audio.clock.now = Math.round((audio.clock.now + STEP_SECONDS) * 1000) / 1000;
    act(() => {
      audio.handle.pump?.();
      const position = player.position();
      if (position + 0.05 < lastPosition) {
        nextTarget = 0;
        wraps += 1;
      }
      lastPosition = position;
      result.current.advanceRhythm(position, audio.clock.now * 1000);
      const due = TARGETS[nextTarget];
      if (due !== undefined && position >= due) {
        if (wraps >= 1) {
          result.current.pressScreen(60);
          result.current.releaseScreen(60);
        }
        nextTarget += 1;
      }
    });
  };

  while (audio.clock.now < SECOND_WRAP_UNHELD + 0.2) step();

  expect(decisions.map((d) => d && [d.verdict, d.clean, d.from, d.to])).toEqual([
    ['hold', false, 0.5, 0.5],
    ['advance', true, 0.5, 0.6],
  ]);
  expect(decisions[0]?.accuracy).toBe(0);
  expect(decisions[1]?.accuracy).toBe(1);
  expect(settled.map((s) => s.clean)).toEqual([false, true]);
  expect(player.speedNow()).toBeCloseTo(0.6);
  player.dispose();
});
