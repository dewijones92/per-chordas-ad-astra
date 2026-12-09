import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMicrophone, RAW_MICROPHONE } from '../src/tuner/microphone.ts';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeStream() {
  const stop = vi.fn();
  return { stop, stream: { getTracks: () => [{ stop }, { stop }] } as unknown as MediaStream };
}

describe('openMicrophone', () => {
  it('asks for a raw microphone, the same for every feature that listens', () => {
    const getUserMedia = vi.fn(() => new Promise<MediaStream>(() => undefined));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    openMicrophone('test', { onOpen: () => () => undefined, onRefused: () => undefined });
    expect(getUserMedia).toHaveBeenCalledWith(RAW_MICROPHONE);
    expect(RAW_MICROPHONE).toEqual({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  });

  it('hands the open stream over, then tells the caller it is ready', async () => {
    const { stream } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    const order: string[] = [];
    openMicrophone('test', {
      onOpen: (given) => {
        order.push(given === stream ? 'open' : 'other stream');
        return () => undefined;
      },
      onReady: () => {
        order.push('ready');
      },
      onRefused: () => {
        order.push('refused');
      },
    });
    await vi.waitFor(() => {
      expect(order).toEqual(['open', 'ready']);
    });
  });

  it('runs the caller cleanup and stops every track when closed, once however often it is closed', async () => {
    const { stream, stop } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    const release = vi.fn();
    const ready = vi.fn();
    const close = openMicrophone('test', {
      onOpen: () => release,
      onReady: ready,
      onRefused: () => undefined,
    });
    await vi.waitFor(() => {
      expect(ready).toHaveBeenCalledTimes(1);
    });
    close();
    close();
    expect(release).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('releases a microphone that opens after it was closed, without telling the caller', async () => {
    const { stream, stop } = fakeStream();
    let resolve: (s: MediaStream) => void = () => undefined;
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: () =>
          new Promise<MediaStream>((r) => {
            resolve = r;
          }),
      },
    });
    const onOpen = vi.fn(() => () => undefined);
    const onRefused = vi.fn();
    openMicrophone('test', { onOpen, onRefused })();
    resolve(stream);
    await vi.waitFor(() => {
      expect(stop).toHaveBeenCalledTimes(2);
    });
    expect(onOpen).not.toHaveBeenCalled();
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('says why when the microphone is refused', async () => {
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: () => Promise.reject(new Error('Permission denied')) },
    });
    const onRefused = vi.fn();
    openMicrophone('test', { onOpen: () => () => undefined, onRefused });
    await vi.waitFor(() => {
      expect(onRefused).toHaveBeenCalledWith('Permission denied');
    });
  });

  it('says so, instead of throwing, when the browser has no microphone support', async () => {
    vi.stubGlobal('navigator', {});
    const onRefused = vi.fn();
    const open = () => openMicrophone('test', { onOpen: () => () => undefined, onRefused });
    expect(open).not.toThrow();
    await vi.waitFor(() => {
      expect(onRefused).toHaveBeenCalledTimes(1);
    });
  });

  it('lets go of the microphone and reports a failure when the caller cannot use the stream', async () => {
    const { stream, stop } = fakeStream();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } });
    const onRefused = vi.fn();
    openMicrophone('test', {
      onOpen: () => {
        throw new Error('no recorder here');
      },
      onRefused,
    });
    await vi.waitFor(() => {
      expect(onRefused).toHaveBeenCalledWith('no recorder here');
    });
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
