import { PitchDetector } from 'pitchy';

export const FFT_SIZE = 4096;
export const MIN_CLARITY = 0.9;
export const MIN_HZ = 40;
export const MAX_HZ = 1400;
const MIN_VOLUME_DECIBELS = -45;

export type PitchStreamState = { state: 'listening' } | { state: 'refused'; message: string };

export interface PitchStreamHandlers {
  onFrame(hz: number, clarity: number, level: number): void;
  onState(state: PitchStreamState): void;
}

export const isUsablePitch = (hz: number, clarity: number): boolean =>
  clarity >= MIN_CLARITY && hz >= MIN_HZ && hz <= MAX_HZ;

export function rmsLevel(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

export type OpenPitchStream = (label: string, handlers: PitchStreamHandlers) => () => void;

export const openPitchStream: OpenPitchStream = (label, handlers) => {
  let closed = false;
  let teardown: (() => void) | null = null;
  let pending: Promise<MediaStream>;
  try {
    pending = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    pending = Promise.reject(e instanceof Error ? e : new Error(String(e)));
  }
  pending
    .then((stream) => {
      if (closed) {
        stream.getTracks().forEach((t) => {
          t.stop();
        });
        console.info(`dewidebug ${label} stopped before the microphone opened; released it`);
        return;
      }
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      source.connect(analyser);
      const detector = PitchDetector.forFloat32Array(analyser.fftSize);
      detector.minVolumeDecibels = MIN_VOLUME_DECIBELS;
      const buffer = new Float32Array(analyser.fftSize);
      let frame = 0;
      const warmUntil = ctx.currentTime + (2 * FFT_SIZE) / ctx.sampleRate;
      const loop = () => {
        if (ctx.currentTime < warmUntil) {
          frame = requestAnimationFrame(loop);
          return;
        }
        analyser.getFloatTimeDomainData(buffer);
        const [pitch, clarity] = detector.findPitch(buffer, ctx.sampleRate);
        handlers.onFrame(pitch, clarity, rmsLevel(buffer));
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      console.info(`dewidebug ${label} listening`, { sampleRate: ctx.sampleRate, fft: FFT_SIZE });
      teardown = () => {
        cancelAnimationFrame(frame);
        stream.getTracks().forEach((t) => {
          t.stop();
        });
        void ctx.close();
        console.info(`dewidebug ${label} stopped`);
      };
      handlers.onState({ state: 'listening' });
    })
    .catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      console.warn(`dewidebug ${label} microphone refused`, { message });
      handlers.onState({ state: 'refused', message });
    });
  return () => {
    if (closed) return;
    closed = true;
    teardown?.();
    teardown = null;
  };
};
