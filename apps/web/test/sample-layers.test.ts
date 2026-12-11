import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PerfNote, Performance } from '../src/music/performance.ts';
import type { PianoPlayer, PlayerEvent } from '../src/music/player.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const FIRST_PLAY_AT = 1;
const STEP_SECONDS = 0.025;
const MIDDLE_FILES = ['60-mf.ogg', '63-mf.ogg'];
const ALL_FILES = ['60-f.ogg', '60-mf.ogg', '60-p.ogg', '63-f.ogg', '63-mf.ogg', '63-p.ogg'];

const MANIFEST = {
  name: 'x',
  author: 'y',
  licence: 'z',
  pitches: [60, 63],
  layers: [
    { name: 'p', velocity: 40 },
    { name: 'mf', velocity: 80 },
    { name: 'f', velocity: 110 },
  ],
  file: '{pitch}-{layer}.ogg',
};

const note = (start: number): PerfNote => ({
  pitch: 60,
  start,
  end: start + 0.2,
  bar: 0,
  velocity: 90,
  staff: 0,
  grace: false,
});

const perfOf = (duration: number): Performance => ({
  title: '',
  notes: [0.5, 1, 1.5].map(note),
  bars: [],
  clicks: [],
  staves: [{ index: 0, part: 0, name: 'Piano', role: 'single' }],
  duration,
  lowest: 60,
  highest: 64,
  keyFifths: 0,
  keyMinor: false,
  baseBpm: null,
  warnings: [],
});

let audio: FakeAudio;
let events: PlayerEvent[];

beforeEach(() => {
  audio = installFakeAudio(FIRST_PLAY_AT, MANIFEST);
  events = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function newPlayer(duration: number): Promise<PianoPlayer> {
  vi.resetModules();
  const { PianoPlayer: Player } = await import('../src/music/player.ts');
  return new Player(perfOf(duration), (event) => {
    events.push(event);
  });
}

function runUntil(time: number): void {
  while (audio.clock.now < time) {
    audio.clock.now = Math.round((audio.clock.now + STEP_SECONDS) * 1000) / 1000;
    audio.handle.pump?.();
  }
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 30));

const sampleFiles = () =>
  audio.fetched
    .filter((url) => url.endsWith('.ogg'))
    .map((url) => url.slice(url.lastIndexOf('/') + 1))
    .sort();

const sampleEvents = () => events.filter((event) => event.kind === 'samples');

it('loads the middle layer first and no other layer while the music plays', async () => {
  const player = await newPlayer(30);
  await player.play();
  runUntil(FIRST_PLAY_AT + 5);
  await settle();

  expect(player.playing).toBe(true);
  expect(sampleFiles()).toEqual(MIDDLE_FILES);
  expect(sampleEvents()).toEqual([{ kind: 'samples', loaded: 2, total: 6, waiting: true }]);
  player.dispose();
});

it('starts the other layers when playback pauses, reports the progress and the end', async () => {
  const player = await newPlayer(30);
  await player.play();
  runUntil(FIRST_PLAY_AT + 2);
  await settle();
  expect(sampleFiles()).toEqual(MIDDLE_FILES);

  player.pause();

  await vi.waitFor(() => {
    expect(sampleFiles()).toEqual(ALL_FILES);
    expect(sampleEvents().at(-1)).toEqual({ kind: 'samples', loaded: 6, total: 6 });
  });
  expect(sampleEvents()).toEqual([
    { kind: 'samples', loaded: 2, total: 6, waiting: true },
    { kind: 'samples', loaded: 2, total: 6 },
    { kind: 'samples', loaded: 6, total: 6 },
  ]);
  player.dispose();
});

it('does not start them for a key pressed while the music is playing', async () => {
  const player = await newPlayer(30);
  await player.play();
  runUntil(FIRST_PLAY_AT + 1);
  player.keyDown(60, 80);
  runUntil(FIRST_PLAY_AT + 3);
  await settle();

  expect(sampleFiles()).toEqual(MIDDLE_FILES);
  player.dispose();
});

it('starts them at once when the first sound is a key pressed while stopped', async () => {
  const player = await newPlayer(30);
  player.keyDown(60, 80);

  await vi.waitFor(() => {
    expect(sampleFiles()).toEqual(ALL_FILES);
    expect(sampleEvents().at(-1)).toEqual({ kind: 'samples', loaded: 6, total: 6 });
  });
  expect(sampleEvents().some((event) => event.waiting === true)).toBe(false);
  player.dispose();
});

it('starts them when the piece reaches its end', async () => {
  const player = await newPlayer(3);
  await player.play();
  runUntil(FIRST_PLAY_AT + 1.5);
  await settle();
  expect(player.playing).toBe(true);
  expect(sampleFiles()).toEqual(MIDDLE_FILES);

  runUntil(FIRST_PLAY_AT + 6);

  await vi.waitFor(() => {
    expect(sampleFiles()).toEqual(ALL_FILES);
  });
  expect(player.playing).toBe(false);
  expect(events.some((event) => event.kind === 'ended')).toBe(true);
  player.dispose();
});

it('shares one preparation between calls made while it is still loading', async () => {
  const player = await newPlayer(30);
  const first = player.prepare();
  const second = player.prepare();
  const third = player.prepare();
  expect(second).toBe(first);
  expect(third).toBe(first);
  await Promise.all([first, second, third]);

  await vi.waitFor(() => {
    expect(sampleEvents().at(-1)).toEqual({ kind: 'samples', loaded: 6, total: 6 });
  });
  expect(sampleEvents()).toEqual([
    { kind: 'samples', loaded: 2, total: 6 },
    { kind: 'samples', loaded: 6, total: 6 },
  ]);
  expect(sampleFiles()).toEqual(ALL_FILES);
  await player.prepare();
  expect(sampleEvents()).toHaveLength(2);
  player.dispose();
});

it('says once that the samples are unavailable when calls overlap, and tries again on the next call', async () => {
  const working = fetch;
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  const player = await newPlayer(30);
  await Promise.all([player.prepare(), player.prepare()]);
  expect(sampleEvents()).toEqual([
    { kind: 'samples', loaded: 0, total: 0, error: 'Error: offline' },
  ]);

  vi.stubGlobal('fetch', working);
  await player.prepare();
  await vi.waitFor(() => {
    expect(sampleFiles()).toEqual(ALL_FILES);
  });
  player.dispose();
});
