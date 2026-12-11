import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MicrophoneHandlers } from '../src/tuner/microphone.ts';

const opened = vi.hoisted(() => ({ handlers: null as MicrophoneHandlers | null }));

vi.mock('../src/tuner/microphone.ts', () => ({
  openMicrophone: (_label: string, handlers: MicrophoneHandlers) => {
    opened.handlers = handlers;
    return vi.fn();
  },
}));

import { startMicRecording, type MicRecordingHandlers } from '../src/looper/mic-recording.ts';

interface FakeChunkEvent {
  data: Blob;
}

class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = () => true;
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: FakeChunkEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onstop: (() => void) | null = null;
  start = vi.fn((_timeslice?: number) => {
    this.state = 'recording';
  });
  stop = vi.fn(() => {
    this.state = 'inactive';
  });
  constructor() {
    FakeRecorder.instances.push(this);
  }
}

const handlersSpy = (): MicRecordingHandlers => ({
  onRecording: vi.fn(),
  onFinished: vi.fn(),
  onFailed: vi.fn(),
  onRefused: vi.fn(),
  onChunk: vi.fn(),
});

describe('the microphone recorder', () => {
  beforeEach(() => {
    FakeRecorder.instances = [];
    opened.handlers = null;
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function open() {
    const handlers = handlersSpy();
    startMicRecording(handlers);
    opened.handlers?.onOpen({} as MediaStream);
    const recorder = FakeRecorder.instances[0];
    if (!recorder) throw new Error('no recorder was made');
    return { handlers, recorder };
  }

  it('asks for a chunk every second, which is what a background tab is checked against', () => {
    const { recorder } = open();
    expect(recorder.start).toHaveBeenCalledWith(1000);
  });

  it('tells the hook about every chunk, so it can check the limit without a timer', () => {
    const { handlers, recorder } = open();
    recorder.ondataavailable?.({ data: new Blob([new Uint8Array(5)]) });
    recorder.ondataavailable?.({ data: new Blob([]) });
    recorder.ondataavailable?.({ data: new Blob([new Uint8Array(5)]) });
    expect(handlers.onChunk).toHaveBeenCalledTimes(3);
  });
});
