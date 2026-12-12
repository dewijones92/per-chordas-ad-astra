import { TrackRef } from '@pcaa/shared';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MicRecordingHandlers, StartMicRecording } from '../src/looper/mic-recording.ts';
import type { CountInPlan, CountInSource } from '../src/metronome/count-in.ts';
import {
  NO_BRIDGE,
  SessionBridgeContext,
  type SessionBridge,
} from '../src/practice/session-bridge.ts';
import {
  isOverRecordingLimit,
  MAX_RECORDING_SECONDS,
  useRecorder,
} from '../src/looper/use-recorder.ts';
import { strings } from '../src/strings.ts';

const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;
const NOW = new Date(2026, 11, 9, 14, 5);
const FILE_NAME = 'My recording 2026-12-09 14-05.wav';

function fakeRecorderDeps() {
  const mic: { handlers: MicRecordingHandlers | null; stop: () => void; cancel: () => void } = {
    handlers: null,
    stop: vi.fn(),
    cancel: vi.fn(),
  };
  const start: StartMicRecording = vi.fn((handlers: MicRecordingHandlers) => {
    mic.handlers = handlers;
    return { stop: mic.stop, cancel: mic.cancel };
  });
  const toWav = vi.fn(() => Promise.resolve({ wav: new ArrayBuffer(100), seconds: 2.5 }));
  const upload = vi.fn((_pieceId: string, file: File) =>
    Promise.resolve(
      TrackRef.parse({ file: 'my-recording-2026-12-09-14-05.wav', name: file.name.slice(0, -4) }),
    ),
  );
  return { mic, start, toWav, upload, now: () => NOW };
}

const handlersOf = (mic: { handlers: MicRecordingHandlers | null }): MicRecordingHandlers => {
  if (!mic.handlers) throw new Error('the recorder was never started');
  return mic.handlers;
};

function fakeCountIn(plan: CountInPlan = { beats: 4, seconds: 0.5 }) {
  const cancel = vi.fn();
  const play = vi.fn((_plan: CountInPlan) => Promise.resolve({ leadSeconds: 0.06, cancel }));
  const source: CountInSource = { plan, play };
  return { source, play, cancel };
}

function setup(
  deps = fakeRecorderDeps(),
  bridge: SessionBridge = NO_BRIDGE,
  countIn?: CountInSource,
) {
  const onRecorded = vi.fn();
  const onKept = vi.fn();
  const hook = renderHook(
    () =>
      useRecorder({
        pieceId: 'piece-1',
        onRecorded,
        onKept,
        ...(countIn ? { countIn } : {}),
        deps: { start: deps.start, toWav: deps.toWav, upload: deps.upload, now: deps.now },
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SessionBridgeContext value={bridge}>{children}</SessionBridgeContext>
      ),
    },
  );
  return { ...deps, ...hook, onRecorded, onKept };
}

async function recordOne(t: ReturnType<typeof setup>) {
  act(() => {
    t.result.current.start();
  });
  act(() => {
    handlersOf(t.mic).onRecording();
  });
  await act(async () => {
    handlersOf(t.mic).onFinished(new Blob([new Uint8Array(10)], { type: 'audio/webm' }));
    await Promise.resolve();
  });
}

describe('recording yourself', () => {
  let urls = 0;
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    urls = 0;
    URL.createObjectURL = vi.fn(() => `blob:recording-${String(++urls)}`);
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
  });

  it('shows each step, then hands over a recording named after the time, and nothing is uploaded', async () => {
    const t = setup();
    expect(t.result.current.phase.kind).toBe('idle');
    act(() => {
      t.result.current.start();
    });
    expect(t.result.current.phase.kind).toBe('starting');
    act(() => {
      handlersOf(t.mic).onRecording();
    });
    expect(t.result.current.phase.kind).toBe('recording');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(t.result.current.elapsedSec).toBeCloseTo(2, 0);
    act(() => {
      t.result.current.stop();
    });
    expect(t.mic.stop).toHaveBeenCalledTimes(1);
    await act(async () => {
      handlersOf(t.mic).onFinished(new Blob([new Uint8Array(10)], { type: 'audio/webm' }));
      await Promise.resolve();
    });
    expect(t.result.current.phase.kind).toBe('idle');
    expect(t.result.current.error).toBeNull();
    expect(t.result.current.recording).toMatchObject({
      url: 'blob:recording-1',
      seconds: 2.5,
      fileName: FILE_NAME,
    });
    expect(t.onRecorded).toHaveBeenCalledTimes(1);
    expect(t.upload).not.toHaveBeenCalled();
  });

  it('allows one recording at a time', () => {
    const t = setup();
    act(() => {
      t.result.current.start();
    });
    act(() => {
      t.result.current.start();
    });
    expect(t.start).toHaveBeenCalledTimes(1);
  });

  it('says why when the microphone is refused, and can be tried again', () => {
    const t = setup();
    act(() => {
      t.result.current.start();
    });
    act(() => {
      handlersOf(t.mic).onRefused('Permission denied');
    });
    expect(t.result.current.error).toBe(strings.tuner.micUnavailable('Permission denied'));
    expect(t.result.current.phase.kind).toBe('idle');
    act(() => {
      t.result.current.start();
    });
    expect(t.start).toHaveBeenCalledTimes(2);
    expect(t.result.current.error).toBeNull();
  });

  it('says so when the browser cannot record or the recorder breaks', () => {
    const t = setup();
    act(() => {
      t.result.current.start();
    });
    act(() => {
      handlersOf(t.mic).onFailed('unsupported');
    });
    expect(t.result.current.error).toBe(strings.recording.unsupported);
    act(() => {
      t.result.current.start();
    });
    act(() => {
      handlersOf(t.mic).onFailed('recorder-error');
    });
    expect(t.result.current.error).toBe(strings.recording.recorderError);
  });

  it('keeps nothing when nothing was heard', async () => {
    const t = setup();
    t.toWav.mockResolvedValueOnce({ wav: new ArrayBuffer(44), seconds: 0.05 });
    await recordOne(t);
    expect(t.result.current.error).toBe(strings.recording.nothingRecorded);
    expect(t.result.current.recording).toBeNull();
    expect(t.onRecorded).not.toHaveBeenCalled();

    act(() => {
      t.result.current.start();
    });
    act(() => {
      handlersOf(t.mic).onRecording();
    });
    await act(async () => {
      handlersOf(t.mic).onFinished(new Blob([]));
      await Promise.resolve();
    });
    expect(t.result.current.error).toBe(strings.recording.nothingRecorded);
    expect(t.toWav).toHaveBeenCalledTimes(1);
  });

  it('reports a recording that could not be decoded', async () => {
    const t = setup();
    t.toWav.mockRejectedValueOnce(new Error('Unable to decode audio data'));
    await recordOne(t);
    expect(t.result.current.error).toBe(strings.recording.failed('Unable to decode audio data'));
    expect(t.result.current.phase.kind).toBe('idle');
  });

  it('stops itself at the size limit of a track and says so', () => {
    const t = setup();
    act(() => {
      t.result.current.start();
    });
    act(() => {
      handlersOf(t.mic).onRecording();
    });
    act(() => {
      vi.advanceTimersByTime((MAX_RECORDING_SECONDS + 2) * 1000);
    });
    expect(t.mic.stop).toHaveBeenCalledTimes(1);
    expect(t.result.current.notice).toBe(strings.recording.limit(13));
  });

  it('decides a recording is over the limit at the limit and not a moment before', () => {
    expect(isOverRecordingLimit(MAX_RECORDING_SECONDS)).toBe(true);
    expect(isOverRecordingLimit(MAX_RECORDING_SECONDS + 60)).toBe(true);
    expect(isOverRecordingLimit(MAX_RECORDING_SECONDS - 0.01)).toBe(false);
    expect(isOverRecordingLimit(0)).toBe(false);
  });

  describe('in a background tab, where the timer is throttled', () => {
    let nowMs = 0;
    const startRecording = () => {
      const t = setup();
      nowMs = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      act(() => {
        t.result.current.start();
      });
      act(() => {
        handlersOf(t.mic).onRecording();
      });
      return t;
    };

    it('stops at the size limit when a recorded chunk arrives, though no timer tick ran', () => {
      const t = startRecording();
      nowMs += (MAX_RECORDING_SECONDS + 5) * 1000;
      act(() => {
        handlersOf(t.mic).onChunk();
      });
      expect(t.mic.stop).toHaveBeenCalledTimes(1);
      expect(t.result.current.notice).toBe(strings.recording.limit(13));
    });

    it('leaves a recording under the limit running when a chunk arrives', () => {
      const t = startRecording();
      nowMs += 60 * 1000;
      act(() => {
        handlersOf(t.mic).onChunk();
      });
      expect(t.mic.stop).not.toHaveBeenCalled();
      expect(t.result.current.notice).toBeNull();
    });

    it('asks the recorder to stop once however many chunks arrive after the limit', () => {
      const t = startRecording();
      nowMs += (MAX_RECORDING_SECONDS + 5) * 1000;
      act(() => {
        handlersOf(t.mic).onChunk();
        handlersOf(t.mic).onChunk();
      });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(t.mic.stop).toHaveBeenCalledTimes(1);
    });

    it('ignores a chunk that arrives after the recording has ended', async () => {
      const t = startRecording();
      await act(async () => {
        handlersOf(t.mic).onFinished(new Blob([new Uint8Array(10)], { type: 'audio/webm' }));
        await Promise.resolve();
      });
      expect(t.result.current.phase.kind).toBe('idle');
      nowMs += (MAX_RECORDING_SECONDS + 5) * 1000;
      act(() => {
        handlersOf(t.mic).onChunk();
      });
      expect(t.mic.stop).not.toHaveBeenCalled();
      expect(t.result.current.notice).toBeNull();
    });
  });

  it('drops a stop pressed before the microphone opened, and ignores what arrives after', () => {
    const t = setup();
    act(() => {
      t.result.current.start();
    });
    act(() => {
      t.result.current.stop();
    });
    expect(t.result.current.phase.kind).toBe('idle');
    act(() => {
      handlersOf(t.mic).onRecording();
      handlersOf(t.mic).onRefused('late');
    });
    expect(t.result.current.phase.kind).toBe('idle');
    expect(t.result.current.error).toBeNull();
  });

  it('replaces an unkept recording with the next one and frees the old one', async () => {
    const t = setup();
    await recordOne(t);
    await recordOne(t);
    expect(t.result.current.recording?.url).toBe('blob:recording-2');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording-1');
    expect(t.onRecorded).toHaveBeenCalledTimes(2);
  });

  it('discards a recording on request', async () => {
    const t = setup();
    await recordOne(t);
    act(() => {
      t.result.current.discard();
    });
    expect(t.result.current.recording).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording-1');
  });

  it('keeps a recording as a track only when asked, through the ordinary track upload', async () => {
    const t = setup();
    await recordOne(t);
    expect(t.upload).not.toHaveBeenCalled();
    await act(async () => {
      t.result.current.keepAsTrack();
      await Promise.resolve();
    });
    expect(t.upload).toHaveBeenCalledTimes(1);
    const [pieceId, file] = t.upload.mock.calls[0] ?? [];
    expect(pieceId).toBe('piece-1');
    expect(file?.name).toBe(FILE_NAME);
    expect(file?.type).toBe('audio/wav');
    expect(file?.size).toBe(100);
    expect(t.result.current.keep).toEqual({
      kind: 'saved',
      file: 'my-recording-2026-12-09-14-05.wav',
      name: 'My recording 2026-12-09 14-05',
    });
    expect(t.onKept).toHaveBeenCalledWith(
      expect.objectContaining({ file: 'my-recording-2026-12-09-14-05.wav' }),
    );
  });

  it('shows a failed save and lets it be tried again', async () => {
    const t = setup();
    await recordOne(t);
    t.upload.mockRejectedValueOnce(new Error('Audio is over 50 MB'));
    await act(async () => {
      t.result.current.keepAsTrack();
      await Promise.resolve();
    });
    expect(t.result.current.keep).toEqual({ kind: 'failed', message: 'Audio is over 50 MB' });
    expect(t.onKept).not.toHaveBeenCalled();
    expect(t.result.current.recording).not.toBeNull();
    await act(async () => {
      t.result.current.keepAsTrack();
      await Promise.resolve();
    });
    expect(t.result.current.keep.kind).toBe('saved');
    expect(t.upload).toHaveBeenCalledTimes(2);
  });

  it('saves only once however often keep is pressed', async () => {
    const t = setup();
    await recordOne(t);
    await act(async () => {
      t.result.current.keepAsTrack();
      t.result.current.keepAsTrack();
      await Promise.resolve();
    });
    expect(t.upload).toHaveBeenCalledTimes(1);
  });

  describe('telling the timed session whether a take would be lost', () => {
    const withBridge = () => {
      const unkeptTake = vi.fn<(unkept: boolean) => void>();
      const bridge: SessionBridge = { ...NO_BRIDGE, unkeptTake };
      const t = setup(fakeRecorderDeps(), bridge);
      const reported = () => unkeptTake.mock.lastCall?.[0] ?? false;
      return { ...t, reported };
    };

    it('reports nothing to lose before anything is recorded', () => {
      const t = withBridge();
      expect(t.reported()).toBe(false);
    });

    it('reports a take in progress, and a finished one that has not been kept', async () => {
      const t = withBridge();
      act(() => {
        t.result.current.start();
      });
      act(() => {
        handlersOf(t.mic).onRecording();
      });
      expect(t.reported()).toBe(true);
      await act(async () => {
        handlersOf(t.mic).onFinished(new Blob([new Uint8Array(10)], { type: 'audio/webm' }));
        await Promise.resolve();
      });
      expect(t.result.current.recording).not.toBeNull();
      expect(t.reported()).toBe(true);
    });

    it('keeps reporting a take whose save failed, and stops once it is kept', async () => {
      const t = withBridge();
      await recordOne(t);
      t.upload.mockRejectedValueOnce(new Error('Audio is over 50 MB'));
      await act(async () => {
        t.result.current.keepAsTrack();
        await Promise.resolve();
      });
      expect(t.result.current.keep.kind).toBe('failed');
      expect(t.reported()).toBe(true);
      await act(async () => {
        t.result.current.keepAsTrack();
        await Promise.resolve();
      });
      expect(t.result.current.keep.kind).toBe('saved');
      expect(t.reported()).toBe(false);
    });

    it('stops reporting a take that was discarded', async () => {
      const t = withBridge();
      await recordOne(t);
      expect(t.reported()).toBe(true);
      act(() => {
        t.result.current.discard();
      });
      expect(t.reported()).toBe(false);
    });

    it('stops reporting when the piece is left', async () => {
      const t = withBridge();
      await recordOne(t);
      expect(t.reported()).toBe(true);
      t.unmount();
      expect(t.reported()).toBe(false);
    });
  });

  describe('the count-in before a take', () => {
    const settle = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };
    const begin = async (t: ReturnType<typeof setup>) => {
      await act(async () => {
        t.result.current.start();
        await Promise.resolve();
      });
    };

    it('plays one bar of clicks first, shows the beat it is on, and opens the microphone only when the bar is over', async () => {
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);

      await begin(t);
      expect(t.result.current.phase).toEqual({ kind: 'counting', beat: 1, beats: 4 });
      expect(countIn.play).toHaveBeenCalledTimes(1);
      expect(countIn.play).toHaveBeenCalledWith({ beats: 4, seconds: 0.5 });
      expect(t.start).not.toHaveBeenCalled();

      await settle(565);
      expect(t.result.current.phase).toEqual({ kind: 'counting', beat: 2, beats: 4 });
      await settle(500);
      expect(t.result.current.phase).toEqual({ kind: 'counting', beat: 3, beats: 4 });
      await settle(500);
      expect(t.result.current.phase).toEqual({ kind: 'counting', beat: 4, beats: 4 });
      expect(t.start).not.toHaveBeenCalled();

      await settle(500);
      expect(t.start).toHaveBeenCalledTimes(1);
      expect(t.result.current.phase.kind).toBe('starting');
      act(() => {
        handlersOf(t.mic).onRecording();
      });
      expect(t.result.current.phase.kind).toBe('recording');
      expect(countIn.play).toHaveBeenCalledTimes(1);
    });

    it('stop during the count-in cancels it, silences the clicks and records nothing', async () => {
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);
      await begin(t);

      act(() => {
        t.result.current.stop();
      });

      expect(t.result.current.phase.kind).toBe('idle');
      expect(countIn.cancel).toHaveBeenCalledTimes(1);
      await settle(10_000);
      expect(t.start).not.toHaveBeenCalled();
      expect(t.result.current.recording).toBeNull();
      expect(t.result.current.error).toBeNull();
      expect(t.onRecorded).not.toHaveBeenCalled();
      expect(t.upload).not.toHaveBeenCalled();
    });

    it('can count in again after a count-in was cancelled', async () => {
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);
      await begin(t);
      act(() => {
        t.result.current.stop();
      });
      await begin(t);
      expect(t.result.current.phase).toEqual({ kind: 'counting', beat: 1, beats: 4 });
      expect(countIn.play).toHaveBeenCalledTimes(2);
    });

    it('ignores a second start while counting in', async () => {
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);
      await begin(t);
      await begin(t);
      expect(countIn.play).toHaveBeenCalledTimes(1);
    });

    it('silences a count-in whose clicks were still being scheduled when stop was pressed', async () => {
      const cancel = vi.fn();
      let release: (playback: { leadSeconds: number; cancel: () => void }) => void = () => {
        throw new Error('the count-in was never asked to play');
      };
      const source: CountInSource = {
        plan: { beats: 4, seconds: 0.5 },
        play: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      };
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, source);
      act(() => {
        t.result.current.start();
      });
      act(() => {
        t.result.current.stop();
      });
      await act(async () => {
        release({ leadSeconds: 0.06, cancel });
        await Promise.resolve();
      });

      expect(cancel).toHaveBeenCalledTimes(1);
      await settle(10_000);
      expect(t.start).not.toHaveBeenCalled();
      expect(t.result.current.phase.kind).toBe('idle');
    });

    it('silences the clicks and never opens the microphone when the piece is left mid count-in', async () => {
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);
      await begin(t);
      t.unmount();
      expect(countIn.cancel).toHaveBeenCalledTimes(1);
      await settle(10_000);
      expect(t.start).not.toHaveBeenCalled();
    });

    it('says why and records nothing when the count-in cannot play', async () => {
      const countIn = fakeCountIn();
      countIn.play.mockRejectedValueOnce(new Error('audio is blocked'));
      const t = setup(fakeRecorderDeps(), NO_BRIDGE, countIn.source);
      await begin(t);

      expect(t.result.current.phase.kind).toBe('idle');
      expect(t.start).not.toHaveBeenCalled();
      expect(t.result.current.error).toBe(strings.recording.countInFailed('audio is blocked'));
    });

    it('is not a take that could be lost while it counts in', async () => {
      const unkeptTake = vi.fn<(unkept: boolean) => void>();
      const countIn = fakeCountIn();
      const t = setup(fakeRecorderDeps(), { ...NO_BRIDGE, unkeptTake }, countIn.source);
      await begin(t);
      expect(unkeptTake.mock.lastCall?.[0]).toBe(false);
    });
  });

  it('discards an unkept recording and stops recording when the piece is left', async () => {
    const t = setup();
    await recordOne(t);
    act(() => {
      t.result.current.start();
    });
    t.unmount();
    expect(t.mic.cancel).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording-1');
  });
});
