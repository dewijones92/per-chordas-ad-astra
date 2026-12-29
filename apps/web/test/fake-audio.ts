import { vi } from 'vitest';

export const PUMP_MS = 25;
export const FAKE_SAMPLE_RATE = 100;

export interface StartedOscillator {
  hz: number;
  at: number;
}

export interface FakeOscillator {
  type: string;
  frequency: { value: number };
  connect: (node: unknown) => unknown;
  addEventListener: () => void;
  start: (at: number) => void;
  stop: (at?: number) => void;
}

export interface FakeGain {
  connect: () => void;
  disconnect: () => void;
  gain: {
    value: number;
    cancelScheduledValues: (at: number) => void;
    setValueAtTime: (value: number, at: number) => void;
    linearRampToValueAtTime: (value: number, at: number) => void;
    exponentialRampToValueAtTime: (value: number, at: number) => void;
    setTargetAtTime: (value: number, at: number, constant: number) => void;
  };
}

export interface FakeAudio {
  clock: { now: number };
  handle: { pump: (() => void) | null };
  starts: StartedOscillator[];
  oscillators: FakeOscillator[];
  gains: FakeGain[];
  fetched: string[];
  sampleStarts: number[];
  sources: { onended: (() => void) | null }[];
  opened: (AudioContextOptions | undefined)[];
  playbackStats: { underrunEvents: number; underrunDuration: number };
}

const param = () => ({ value: 0 });

export function fakeBuffer(level = 0): AudioBuffer {
  const samples = new Float32Array(FAKE_SAMPLE_RATE).fill(level);
  return {
    sampleRate: FAKE_SAMPLE_RATE,
    duration: samples.length / FAKE_SAMPLE_RATE,
    getChannelData: () => samples,
    copyToChannel: () => undefined,
  } as unknown as AudioBuffer;
}

export const deskParts = {
  sampleRate: FAKE_SAMPLE_RATE,
  destination: {},
  createBuffer: () => fakeBuffer(),
  createChannelMerger: () => ({ connect: vi.fn() }),
  createWaveShaper: () => ({ curve: null, connect: vi.fn(), disconnect: vi.fn() }),
  createConvolver: () => ({ normalize: true, buffer: null, connect: vi.fn() }),
  createDynamicsCompressor: () => ({
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
};

export const ONE_KEY_PIANO = {
  name: 'x',
  author: 'y',
  licence: 'z',
  pitches: [60],
  layers: [{ name: 'mf', velocity: 80 }],
  file: '{pitch}-{layer}.ogg',
};

const TUNING = {
  room: { file: 'room.wav', gain: 1, sampleRate: FAKE_SAMPLE_RATE },
  levels: { '60': { mf: 0 } },
};

export function servePiano(manifest: object, fetched: string[] = []): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      fetched.push(url);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(url.endsWith('manifest.json') ? manifest : TUNING),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      });
    }),
  );
}

export function installFakeAudio(startAt: number, sampleManifest?: object): FakeAudio {
  const clock = { now: startAt };
  const handle: FakeAudio['handle'] = { pump: null };
  const starts: StartedOscillator[] = [];
  const oscillators: FakeOscillator[] = [];
  const gains: FakeGain[] = [];
  const fetched: string[] = [];
  const sampleStarts: number[] = [];
  const sources: FakeAudio['sources'] = [];
  const opened: FakeAudio['opened'] = [];
  const playbackStats = { underrunEvents: 0, underrunDuration: 0 };
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      constructor(options?: AudioContextOptions) {
        opened.push(options);
        Object.assign(this, deskParts, { playbackStats });
      }
      get currentTime() {
        return clock.now;
      }
      resume = vi.fn(() => Promise.resolve());
      suspend = vi.fn(() => Promise.resolve());
      createOscillator = () => {
        const frequency = { value: 0 };
        const oscillator: FakeOscillator = {
          type: 'sine',
          connect: vi.fn((node: unknown) => node),
          addEventListener: vi.fn(),
          frequency,
          start: vi.fn((at: number) => {
            starts.push({ hz: frequency.value, at });
          }),
          stop: vi.fn(),
        };
        oscillators.push(oscillator);
        return oscillator;
      };
      createGain = () => {
        const gain: FakeGain = {
          connect: vi.fn(),
          disconnect: vi.fn(),
          gain: {
            value: 0,
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn(),
          },
        };
        gains.push(gain);
        return gain;
      };
      createBufferSource = () => {
        const source = {
          buffer: null,
          playbackRate: { value: 1 },
          connect: vi.fn(),
          start: vi.fn((at: number) => {
            sampleStarts.push(at);
          }),
          stop: vi.fn(),
          onended: null,
        };
        sources.push(source);
        return source;
      };
      decodeAudioData = vi.fn(() => Promise.resolve(fakeBuffer(0.1)));
      close = vi.fn();
    },
  );
  if (sampleManifest) servePiano(sampleManifest, fetched);
  else vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no samples')));
  const realSetInterval = window.setInterval.bind(window);
  vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    if (ms !== PUMP_MS) return realSetInterval(fn, ms);
    handle.pump = fn;
    return 1;
  }) as typeof window.setInterval);
  return {
    clock,
    handle,
    starts,
    oscillators,
    gains,
    fetched,
    sampleStarts,
    sources,
    opened,
    playbackStats,
  };
}
