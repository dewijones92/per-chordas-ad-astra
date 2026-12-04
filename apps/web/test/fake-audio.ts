import { vi } from 'vitest';

export const PUMP_MS = 25;

export interface FakeAudio {
  clock: { now: number };
  handle: { pump: (() => void) | null };
}

export function installFakeAudio(startAt: number): FakeAudio {
  const clock = { now: startAt };
  const handle: FakeAudio['handle'] = { pump: null };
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
    handle.pump = fn;
    return 1;
  }) as typeof window.setInterval);
  return { clock, handle };
}
