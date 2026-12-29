import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followGain } from '../src/music/gain-line.ts';
import {
  fadeOut,
  makePianoGraph,
  roomGain,
  sideOf,
  type PianoSamples,
} from '../src/music/piano-graph.ts';
import { limiterMakeup, makeExactDesk } from '../src/music/sound-desk.ts';
import { fakeBuffer, installFakeAudio, ONE_KEY_PIANO, type FakeAudio } from './fake-audio.ts';
import { wiredAudio } from './support/wired-audio.ts';

const samples: PianoSamples = {
  manifest: () => ONE_KEY_PIANO,
  levels: () => ({ '60': { mf: 6 } }),
  buffer: () => fakeBuffer(),
};

const automation = () => {
  const moves: (string | number)[][] = [];
  const param = {
    cancelScheduledValues: (at: number) => moves.push(['cancel', at]),
    setValueAtTime: (value: number, at: number) => moves.push(['set', value, at]),
    linearRampToValueAtTime: (value: number, at: number) => moves.push(['line', value, at]),
  };
  return { moves, param: param as unknown as AudioParam };
};

describe('where a key sits and how much room it has', () => {
  it('spreads the keys from left to right, but never all the way', () => {
    expect([21, 48, 60, 66, 108].map(sideOf)).toEqual([-0.35, -0.2, 0, 0.1, 0.35]);
  });

  it('keeps the room as loud on a device with another sample rate', () => {
    const room = { gain: 2, sampleRate: 44_100 };
    expect(roomGain(0.2, room, 44_100)).toBeCloseTo(0.4, 9);
    expect(roomGain(0.2, room, 88_200)).toBeCloseTo(0.2, 9);
  });

  it('takes back what the limiter adds on its own', () => {
    expect(limiterMakeup(-4, 20)).toBeCloseTo(1.3, 2);
  });
});

describe('the nodes behind the keys', () => {
  const played = () => {
    const wired = wiredAudio();
    const piano = makePianoGraph(wired.ctx, samples, { room: 0.2, level: 1 });
    return { wired, piano };
  };

  it('give each key its own share of left and right, as far to a side as the key is', () => {
    const { wired, piano } = played();
    for (const pitch of [21, 48, 60, 66, 108]) {
      const { gain } = piano.strike(pitch, 80, 1, 2);
      const [left, right] = wired.sidesOf(gain);
      expect(left).toBeCloseTo(1 - sideOf(pitch) * 0.5, 12);
      expect(right).toBeCloseTo(1 + sideOf(pitch) * 0.5, 12);
    }
  });

  it('go away with the keys: however many different ones were played, the same few are left', () => {
    const { wired, piano } = played();
    const atRest = wired.connected();
    const strikeAll = (pitches: readonly number[]) =>
      pitches.map((pitch) => piano.strike(pitch, 80, 1, 2));
    const everyKey = Array.from({ length: 88 }, (_, i) => 21 + i);
    const few = strikeAll([40, 60]);
    expect(wired.connected()).toBeGreaterThan(atRest);
    for (const voice of few) voice.unplug();
    expect(wired.connected()).toBe(atRest);
    for (const voice of strikeAll(everyKey)) voice.unplug();
    expect(wired.connected()).toBe(atRest);
    expect(atRest).toBeLessThan(10);
  });
});

describe('the level over time that comes with a performance', () => {
  const points = [
    [1, 1],
    [2, 0.5],
    [3, 1],
  ] as const;

  it('is followed with straight lines from the start', () => {
    const { moves, param } = automation();
    followGain(param, points, 0, 10);
    expect(moves).toEqual([
      ['cancel', 10],
      ['set', 1, 10],
      ['set', 1, 11],
      ['line', 0.5, 12],
      ['line', 1, 13],
    ]);
  });

  it('is picked up halfway along a line after a jump, and is 1 after the last point', () => {
    const { moves, param } = automation();
    followGain(param, points, 2.5, 10);
    expect(moves).toEqual([
      ['cancel', 10],
      ['set', 0.75, 10],
      ['line', 1, 10.5],
    ]);
    const after = automation();
    followGain(after.param, points, 5, 10);
    expect(after.moves).toEqual([
      ['cancel', 10],
      ['set', 1, 10],
    ]);
  });
});

describe('one struck key', () => {
  let audio: FakeAudio;

  beforeEach(() => {
    audio = installFakeAudio(0);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const graph = (from: PianoSamples = samples) =>
    makePianoGraph(new AudioContext(), from, { room: 0.2, level: 1 });

  it('sounds for its length and a short fade, at the level written for that key', () => {
    const voice = graph().strike(60, 80, 1, 1.3);
    expect(voice.source.start).toHaveBeenCalledExactlyOnceWith(1);
    expect(voice.stopAt).toBeCloseTo(1.58, 9);
    expect(voice.end).toBeCloseTo(1.3, 9);
    expect(voice.peak).toBeCloseTo(10 ** (6 / 20), 9);
    const lines = vi.mocked(voice.gain.gain.linearRampToValueAtTime).mock.calls;
    expect(lines).toHaveLength(12);
    expect(lines[5]?.[0]).toBeCloseTo(voice.peak * 0.25, 9);
    expect(lines.at(-1)?.[0]).toBe(0);
    expect(lines.at(-1)?.[1]).toBeCloseTo(1.58, 9);
  });

  it('never outlasts its recording, and fades before that ends', () => {
    const voice = graph().strike(60, 80, 1, 9);
    expect(voice.stopAt).toBeCloseTo(2, 9);
    expect(voice.end).toBeCloseTo(1.5, 9);
  });

  it('is a plain tone when its recording is missing', () => {
    const { strike } = graph({ ...samples, buffer: () => undefined });
    const { source } = strike(69, 80, 1, 2) as { source: AudioScheduledSourceNode };
    expect((source as OscillatorNode).frequency.value).toBe(440);
  });

  it('has a fixed level with room to spare when the level over time does not fit', () => {
    const limiter = [
      [1, 1],
      [2, 0.5],
    ] as const;
    makeExactDesk(new AudioContext(), samples, { room: 0.2, level: 1, limiter }).steady(3);
    const sets = audio.gains.flatMap((g) => vi.mocked(g.gain.setValueAtTime).mock.calls);
    expect(sets).toEqual([[0.4, 3]]);
  });

  it.each([
    [0, [1, 0.5]],
    [5, [0.8, 0.4]],
    [-1, [0.8, 0.4]],
  ])('moved by %i keys follows the level over time at the right share', (transpose, levels) => {
    const limiter = [
      [0, 1],
      [2, 0.5],
    ] as const;
    const desk = makeExactDesk(new AudioContext(), samples, { room: 0.2, level: 1, limiter });
    desk.follow(0, 3, transpose);
    const sets = audio.gains.flatMap((g) => vi.mocked(g.gain.setValueAtTime).mock.calls);
    const lines = audio.gains.flatMap((g) => vi.mocked(g.gain.linearRampToValueAtTime).mock.calls);
    expect(sets).toEqual([[levels[0], 3]]);
    expect(lines).toEqual([[levels[1], 5]]);
  });

  it('can be silenced early, and one that has not started is never heard', () => {
    const { strike } = graph();
    const sounding = strike(60, 80, 1, null);
    fadeOut(sounding, 1.5, 0.06);
    expect(sounding.stopAt).toBeCloseTo(1.56, 9);
    const waiting = strike(60, 80, 2, 3);
    fadeOut(waiting, 1.5, 0.06);
    expect(waiting.stopAt).toBe(1.5);
    expect(waiting.source.stop).toHaveBeenLastCalledWith(1.5);
  });
});
