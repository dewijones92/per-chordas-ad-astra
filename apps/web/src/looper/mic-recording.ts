import { openMicrophone } from '../tuner/microphone.ts';
import {
  encodeWav,
  mixToMono,
  pickRecorderMime,
  RECORDING_SAMPLE_RATE,
} from './recording-audio.ts';

export type RecorderFailure = 'unsupported' | 'recorder-error';

export interface MicRecordingHandlers {
  onRecording(): void;
  onChunk(): void;
  onFinished(recorded: Blob): void;
  onFailed(reason: RecorderFailure): void;
  onRefused(message: string): void;
}

export interface MicRecording {
  stop(): void;
  cancel(): void;
}

export type StartMicRecording = (handlers: MicRecordingHandlers) => MicRecording;

export interface DecodedRecording {
  wav: ArrayBuffer;
  seconds: number;
}

export type RecordingToWav = (recorded: Blob) => Promise<DecodedRecording>;

export const startMicRecording: StartMicRecording = (handlers) => {
  if (typeof MediaRecorder === 'undefined') {
    console.warn('dewidebug recording not started: this browser has no MediaRecorder');
    queueMicrotask(() => {
      handlers.onFailed('unsupported');
    });
    return {
      stop: () => undefined,
      cancel: () => undefined,
    };
  }
  const chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  let delivering = true;
  let closeMicrophone: () => void = () => undefined;
  closeMicrophone = openMicrophone('recording', {
    onOpen: (stream) => {
      const requested = pickRecorderMime((type) => MediaRecorder.isTypeSupported(type));
      const created = requested
        ? new MediaRecorder(stream, { mimeType: requested })
        : new MediaRecorder(stream);
      recorder = created;
      created.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
        handlers.onChunk();
      };
      created.onerror = () => {
        console.warn('dewidebug recording recorder error; discarding what was captured', {
          chunks: chunks.length,
        });
        delivering = false;
        closeMicrophone();
        handlers.onFailed('recorder-error');
      };
      created.onstop = () => {
        const bytes = chunks.reduce((total, chunk) => total + chunk.size, 0);
        console.info('dewidebug recording recorder stopped', {
          chunks: chunks.length,
          bytes,
          mimeType: created.mimeType,
          delivering,
        });
        closeMicrophone();
        if (delivering) handlers.onFinished(new Blob(chunks, { type: created.mimeType }));
      };
      created.start(1000);
      console.info('dewidebug recording started', {
        mimeType: created.mimeType,
        requested: requested ?? 'browser default',
      });
      return () => {
        if (created.state !== 'inactive') created.stop();
      };
    },
    onReady: () => {
      handlers.onRecording();
    },
    onRefused: (message) => {
      handlers.onRefused(message);
    },
  });
  let stopRequested = false;
  return {
    stop: () => {
      if (stopRequested) return;
      stopRequested = true;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
        return;
      }
      console.info('dewidebug recording stop before the recorder started; discarding');
      delivering = false;
      closeMicrophone();
    },
    cancel: () => {
      console.info('dewidebug recording cancelled', { recording: recorder?.state === 'recording' });
      delivering = false;
      closeMicrophone();
    },
  };
};

export const recordingToWav: RecordingToWav = async (recorded) => {
  const context = new OfflineAudioContext(1, 1, RECORDING_SAMPLE_RATE);
  const audio = await context.decodeAudioData(await recorded.arrayBuffer());
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i),
  );
  const samples = mixToMono(channels);
  console.info('dewidebug recording decoded', {
    channels: audio.numberOfChannels,
    sampleRate: audio.sampleRate,
    seconds: Math.round((samples.length / audio.sampleRate) * 10) / 10,
    encodedBytes: recorded.size,
  });
  return { wav: encodeWav(samples, audio.sampleRate), seconds: samples.length / audio.sampleRate };
};
