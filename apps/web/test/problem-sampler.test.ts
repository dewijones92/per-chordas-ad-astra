import { NOT_SUPPORTED, type ProblemSample } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LevelTap, levelOf } from '../src/problem/level-tap.ts';
import type { SlowSpells } from '../src/problem/page-watch.ts';
import { PumpCounts } from '../src/problem/pump-counts.ts';
import { LOOK_EVERY_MS, Sampler } from '../src/problem/sampler.ts';
import {
  openSound,
  playerGone,
  playerSounds,
  type MeasuredPlayer,
} from '../src/sound/open-sounds.ts';

const SAMPLE_RATE = 1000;
const quiet: SlowSpells = {
  takeTasks: () => NOT_SUPPORTED,
  takeFrames: () => ({ count: 2, longestMs: 60 }),
};

const made: FakeContext[] = [];

class FakeContext {
  state = 'running';
  currentTime = 0;
  sampleRate = SAMPLE_RATE;
  baseLatency = 0.02;
  constructor() {
    made.push(this);
  }
}

function outputOf(level: number, currentTime = () => 0) {
  const connect = vi.fn();
  const disconnect = vi.fn();
  const analysers: unknown[] = [];
  const splitter = { connect: vi.fn(), disconnect: vi.fn() };
  const context = {
    sampleRate: SAMPLE_RATE,
    get currentTime() {
      return currentTime();
    },
    destination: 'destination',
    createChannelSplitter: () => splitter,
    createAnalyser: () => {
      const analyser = {
        fftSize: 0,
        connect: vi.fn(),
        getFloatTimeDomainData: (into: Float32Array) => {
          into.fill(level);
        },
      };
      analysers.push(analyser);
      return analyser;
    },
  };
  return {
    node: { context, connect, disconnect } as unknown as AudioNode,
    connect,
    disconnect,
    splitter,
    analysers,
  };
}

function playerWith(output: () => AudioNode | null): MeasuredPlayer {
  return {
    meter: null,
    output,
    facts: () => ({
      sound: 'listen',
      pieceId: 'waltz',
      version: 'a.notes.json',
      playing: true,
      position: 1.23456,
      speed: 1,
      transpose: 0,
      voices: 4,
      nodes: 12,
    }),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeContext);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const ctx of made.splice(0)) ctx.state = 'closed';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('how loud it is', () => {
  it('finds the loudest moment and counts the short stretches at full strength', () => {
    const samples = new Float32Array(40);
    samples[5] = -0.97;
    samples[6] = 0.96;
    samples[25] = 0.99;
    expect(levelOf(samples, 10)).toEqual({ loudest: Math.fround(0.99), ceilingReached: 2 });
  });

  it('listens beside the sound, never in its way, and leaves nothing behind', () => {
    let time = 0;
    const out = outputOf(0.5, () => time);
    const tap = new LevelTap(out.node);
    expect(out.connect).toHaveBeenCalledExactlyOnceWith(out.splitter);
    for (const analyser of out.analysers)
      expect((analyser as { connect: unknown }).connect).not.toHaveBeenCalled();
    tap.look();
    expect(tap.take()).toEqual({ loudest: 0, ceilingReached: 0 });
    time = 1;
    tap.look();
    expect(tap.take()).toEqual({ loudest: 0.5, ceilingReached: 0 });
    tap.remove();
    expect(out.disconnect).toHaveBeenCalledExactlyOnceWith(out.splitter);
  });
});

describe('the timer that hands out the notes', () => {
  it('says how late it was at worst, and how close to too late the notes came', () => {
    let now = 0;
    const counts = new PumpCounts(() => now);
    counts.begin();
    for (const at of [0, 25, 90, 115]) {
      now = at;
      counts.tick(25);
    }
    counts.scheduled(0.1);
    counts.scheduled(-0.02);
    expect(counts.take()).toEqual({
      ticks: 4,
      worstLateMs: 40,
      scheduled: 2,
      inThePast: 1,
      leastAheadMs: -20,
    });
    now = 5000;
    counts.begin();
    counts.tick(25);
    expect(counts.take()).toMatchObject({ ticks: 1, worstLateMs: 0, leastAheadMs: null });
  });
});

describe('measuring once a second', () => {
  const run = () => {
    const samples: ProblemSample[] = [];
    let now = 0;
    const sampler = new Sampler(
      (sample) => samples.push(sample),
      quiet,
      () => now,
    );
    const pass = (ms: number) => {
      for (let spent = 0; spent < ms; spent += LOOK_EVERY_MS) {
        now += LOOK_EVERY_MS;
        vi.advanceTimersByTime(LOOK_EVERY_MS);
      }
    };
    return { samples, sampler, pass };
  };

  it('says plainly what this browser cannot tell, and gives the rest', () => {
    const ctx = openSound('listen');
    const { samples, sampler, pass } = run();
    sampler.start();
    pass(1000);
    sampler.stop();
    expect(ctx.state).toBe('running');
    expect(samples.map(({ atMs }) => atMs)).toEqual([0, 1000, 1000]);
    expect(samples[1]).toMatchObject({
      atMs: 1000,
      longTasks: NOT_SUPPORTED,
      longFrames: { count: 2, longestMs: 60 },
      memoryMb: NOT_SUPPORTED,
      sounds: [
        {
          sound: 'listen',
          state: 'running',
          sampleRate: SAMPLE_RATE,
          baseLatencyMs: 20,
          outputLatencyMs: NOT_SUPPORTED,
          playback: NOT_SUPPORTED,
        },
      ],
    });
  });

  it('shows the clock of the sound falling behind, and the counts a newer browser keeps', () => {
    openSound('listen');
    const ctx = made[0];
    if (!ctx) throw new Error('no sound was opened');
    Object.assign(ctx, { playbackStats: { underrunEvents: 3, underrunDuration: 0.1 } });
    const { samples, sampler, pass } = run();
    sampler.start();
    ctx.currentTime += 1;
    pass(1000);
    ctx.currentTime += 0.9;
    pass(1000);
    ctx.state = 'suspended';
    pass(1000);
    sampler.stop();
    expect(samples.map(({ sounds }) => sounds[0]?.clockBehindMs)).toEqual([0, 0, 100, null, null]);
    expect(samples[0]?.sounds[0]?.playback).toEqual({ underrunEvents: 3, underrunDuration: 0.1 });
  });

  it('knows the count of dropouts from before the button, so that the first second counts too', () => {
    openSound('listen');
    const playbackStats = { underrunEvents: 5, underrunDuration: 0.1 };
    Object.assign(made[0] ?? {}, { playbackStats });
    const { samples, sampler, pass } = run();
    sampler.start();
    playbackStats.underrunEvents = 8;
    pass(1000);
    sampler.stop();
    const counted = samples.map(({ sounds }) => sounds[0]?.playback);
    expect(counted[0]).toMatchObject({ underrunEvents: 5 });
    expect(counted[1]).toMatchObject({ underrunEvents: 8 });
  });

  it('measures a player only while recording, one that starts later too, and lets go of it', () => {
    let time = 0;
    const out = outputOf(0.99, () => time);
    const early = playerWith(() => null);
    const late = playerWith(() => out.node);
    playerSounds(early);
    const { samples, sampler, pass } = run();
    expect(early.meter).toBeNull();
    sampler.start();
    playerSounds(late);
    expect(late.meter).not.toBeNull();
    pass(500);
    time = 0.5;
    late.meter?.scheduled(0.05);
    pass(500);
    expect(samples[1]?.players).toHaveLength(2);
    expect(samples[1]?.players[0]).toMatchObject({ loudest: null, ceilingReached: null });
    expect(samples[1]?.players[1]).toMatchObject({
      pieceId: 'waltz',
      position: 1.23,
      voices: 4,
      notesScheduled: 1,
      leastAheadMs: 50,
      loudest: 0.99,
      ceilingReached: 100,
    });
    playerGone(early);
    pass(1000);
    expect(early.meter).toBeNull();
    expect(samples[2]?.players).toHaveLength(1);
    sampler.stop();
    expect(late.meter).toBeNull();
    expect(out.disconnect).toHaveBeenCalledOnce();
    playerGone(late);
  });

  it('hears a player from the moment it sounds, and up to the moment it stops', () => {
    let time = 0;
    const out = outputOf(0.99, () => time);
    const player = playerWith(() => out.node);
    const { samples, sampler, pass } = run();
    sampler.start();
    playerSounds(player);
    expect(out.connect).toHaveBeenCalledExactlyOnceWith(out.splitter);
    time = 0.4;
    pass(1000);
    expect(samples[1]?.players[0]).toMatchObject({ loudest: 0.99, ceilingReached: 80 });
    time = 0.65;
    sampler.stop();
    playerGone(player);
    expect(samples[2]?.players[0]).toMatchObject({ loudest: 0.99, ceilingReached: 50 });
  });

  it('still says what a player did just before it left', () => {
    let time = 0;
    const out = outputOf(0.99, () => time);
    const player = playerWith(() => out.node);
    playerSounds(player);
    const { samples, sampler, pass } = run();
    sampler.start();
    pass(500);
    time = 0.1;
    player.meter?.scheduled(-0.02);
    playerGone(player);
    expect(player.meter).toBeNull();
    pass(1500);
    sampler.stop();
    expect(samples.map(({ players }) => players.length)).toEqual([1, 1, 0, 0]);
    expect(samples[1]?.players[0]).toMatchObject({
      notesInThePast: 1,
      leastAheadMs: -20,
      loudest: 0.99,
      ceilingReached: 20,
    });
  });

  it('keeps how loud it was when a player changes to another output', () => {
    let time = 0;
    const loud = outputOf(0.99, () => time);
    const soft = outputOf(0.1, () => time);
    let output = loud.node;
    const player = playerWith(() => output);
    playerSounds(player);
    const { samples, sampler, pass } = run();
    sampler.start();
    time = 0.4;
    output = soft.node;
    pass(500);
    time = 0.9;
    pass(500);
    sampler.stop();
    playerGone(player);
    expect(loud.disconnect).toHaveBeenCalledOnce();
    expect(samples[1]?.players[0]).toMatchObject({ loudest: 0.99, ceilingReached: 80 });
    expect(samples[2]?.players[0]).toMatchObject({ loudest: 0, ceilingReached: 0 });
  });

  it('goes on when a player has unplugged its sound before it was let go', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const out = outputOf(0.5);
    out.disconnect.mockImplementation(() => {
      throw new Error('not connected');
    });
    const player = playerWith(() => out.node);
    playerSounds(player);
    const { samples, sampler, pass } = run();
    sampler.start();
    pass(1000);
    playerGone(player);
    pass(2000);
    expect(samples.map(({ players }) => players.length)).toEqual([1, 1, 0, 0]);
    expect(out.splitter.disconnect).toHaveBeenCalledOnce();
    sampler.stop();
  });

  it('goes on without the loudness where the browser cannot measure it', () => {
    const output = { context: {} } as unknown as AudioNode;
    const player = playerWith(() => output);
    playerSounds(player);
    const { samples, sampler, pass } = run();
    sampler.start();
    pass(1000);
    sampler.stop();
    playerGone(player);
    expect(samples[1]?.players[0]).toMatchObject({ loudest: null, notesScheduled: 0 });
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
