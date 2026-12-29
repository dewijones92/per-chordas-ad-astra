import { PitchDetector } from 'pitchy';
import { openSound } from '../sound/open-sounds.ts';
import { openMicrophone } from './microphone.ts';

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

export const openPitchStream: OpenPitchStream = (label, handlers) =>
  openMicrophone(label, {
    onOpen: (stream) => {
      const ctx = openSound('tuner');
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
      return () => {
        cancelAnimationFrame(frame);
        void ctx.close();
        console.info(`dewidebug ${label} stopped`);
      };
    },
    onReady: () => {
      handlers.onState({ state: 'listening' });
    },
    onRefused: (message) => {
      handlers.onState({ state: 'refused', message });
    },
  });
