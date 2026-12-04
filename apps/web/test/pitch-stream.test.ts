import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isUsablePitch,
  MAX_HZ,
  MIN_CLARITY,
  MIN_HZ,
  openPitchStream,
  rmsLevel,
  type PitchStreamState,
} from '../src/tuner/pitch-stream.ts';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what counts as a reading', () => {
  it('needs a clear pitch inside the range of a guitar or piano', () => {
    expect(isUsablePitch(110, MIN_CLARITY)).toBe(true);
    expect(isUsablePitch(110, MIN_CLARITY - 0.01)).toBe(false);
    expect(isUsablePitch(MIN_HZ, 1)).toBe(true);
    expect(isUsablePitch(MIN_HZ - 1, 1)).toBe(false);
    expect(isUsablePitch(MAX_HZ, 1)).toBe(true);
    expect(isUsablePitch(MAX_HZ + 1, 1)).toBe(false);
    expect(isUsablePitch(Number.NaN, 1)).toBe(false);
  });

  it('measures how loud a buffer is as its root mean square', () => {
    expect(rmsLevel(new Float32Array(0))).toBe(0);
    expect(rmsLevel(new Float32Array([0, 0, 0, 0]))).toBe(0);
    expect(rmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 6);
    expect(rmsLevel(new Float32Array([1, 0, 0, 0]))).toBeCloseTo(0.5, 6);
  });
});

describe('openPitchStream', () => {
  const handlers = () => {
    const states: PitchStreamState[] = [];
    return {
      states,
      given: {
        onFrame: () => undefined,
        onState: (state: PitchStreamState) => {
          states.push(state);
        },
      },
    };
  };

  it('asks for a raw microphone: no echo cancelling, noise suppression or gain control', () => {
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => undefined));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    openPitchStream('test', handlers().given);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  });

  it('releases a microphone that opens after it was closed, and says nothing', async () => {
    const trackStop = vi.fn();
    let resolve: (stream: MediaStream) => void = () => undefined;
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((r) => {
          resolve = r;
        }),
    );
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const { given, states } = handlers();
    const close = openPitchStream('test', given);
    close();
    close();
    resolve({
      getTracks: () => [{ stop: trackStop }, { stop: trackStop }],
    } as unknown as MediaStream);
    await vi.waitFor(() => {
      expect(trackStop).toHaveBeenCalledTimes(2);
    });
    expect(states).toEqual([]);
  });

  it('says why when the microphone is refused', async () => {
    const getUserMedia = vi.fn(() => Promise.reject(new Error('Permission denied')));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const { given, states } = handlers();
    openPitchStream('test', given);
    await vi.waitFor(() => {
      expect(states).toEqual([{ state: 'refused', message: 'Permission denied' }]);
    });
  });

  it('says so, instead of throwing, when the browser has no microphone support', async () => {
    vi.stubGlobal('navigator', {});
    const { given, states } = handlers();
    expect(() => openPitchStream('test', given)).not.toThrow();
    await vi.waitFor(() => {
      expect(states).toHaveLength(1);
    });
    expect(states[0]).toMatchObject({ state: 'refused' });
  });
});
