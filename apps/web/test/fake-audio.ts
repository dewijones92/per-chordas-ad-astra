import { vi } from 'vitest';

export const PUMP_MS = 25;

export interface StartedOscillator {
  hz: number;
  at: number;
}

export interface FakeAudio {
  clock: { now: number };
  handle: { pump: (() => void) | null };
  starts: StartedOscillator[];
  fetched: string[];
}

export function installFakeAudio(startAt: number, sampleManifest?: object): FakeAudio {
  const clock = { now: startAt };
  const handle: FakeAudio['handle'] = { pump: null };
  const starts: StartedOscillator[] = [];
  const fetched: string[] = [];
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      get currentTime() {
        return clock.now;
      }
      createOscillator = () => {
        const frequency = { value: 0 };
        return {
          type: 'sine',
          connect: vi.fn((node: unknown) => node),
          addEventListener: vi.fn(),
          frequency,
          start: vi.fn((at: number) => {
            starts.push({ hz: frequency.value, at });
          }),
          stop: vi.fn(),
        };
      };
      createGain = () => ({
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
      });
      createBufferSource = () => ({
        buffer: null,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      });
      decodeAudioData = vi.fn(() => Promise.resolve({}));
      close = vi.fn();
    },
  );
  vi.stubGlobal(
    'fetch',
    sampleManifest
      ? vi.fn((url: string) => {
          fetched.push(url);
          return Promise.resolve(
            url.endsWith('manifest.json')
              ? { ok: true, json: () => Promise.resolve(sampleManifest) }
              : { ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) },
          );
        })
      : vi.fn().mockRejectedValue(new Error('no samples')),
  );
  const realSetInterval = window.setInterval.bind(window);
  vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    if (ms !== PUMP_MS) return realSetInterval(fn, ms);
    handle.pump = fn;
    return 1;
  }) as typeof window.setInterval);
  return { clock, handle, starts, fetched };
}
