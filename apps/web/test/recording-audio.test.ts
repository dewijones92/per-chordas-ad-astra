import { kindOfFile, MAX_TRACK_BYTES, safeFileName } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import {
  encodeWav,
  maxRecordingSeconds,
  mixToMono,
  pickRecorderMime,
  RECORDER_MIME_CANDIDATES,
  RECORDING_SAMPLE_RATE,
  recordingFileName,
} from '../src/looper/recording-audio.ts';

const ascii = (view: DataView, offset: number, length: number): string =>
  String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));

describe('a recording written as a WAV file', () => {
  it('has a correct 16-bit mono PCM header for its length and rate', () => {
    const view = new DataView(encodeWav(new Float32Array(100), 32_000));
    expect(ascii(view, 0, 4)).toBe('RIFF');
    expect(ascii(view, 8, 4)).toBe('WAVE');
    expect(ascii(view, 12, 4)).toBe('fmt ');
    expect(ascii(view, 36, 4)).toBe('data');
    expect(view.byteLength).toBe(44 + 200);
    expect(view.getUint32(4, true)).toBe(36 + 200);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(32_000);
    expect(view.getUint32(28, true)).toBe(64_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(200);
  });

  it('writes each sample as a signed 16-bit value and clips what is out of range', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 0.5, 2, -3]), 32_000));
    const at = (i: number) => view.getInt16(44 + i * 2, true);
    expect([at(0), at(1), at(2), at(3), at(4), at(5)]).toEqual([
      0, 32_767, -32_768, 16_384, 32_767, -32_768,
    ]);
  });

  it('is an empty but valid file when nothing was recorded', () => {
    const view = new DataView(encodeWav(new Float32Array(0), RECORDING_SAMPLE_RATE));
    expect(view.byteLength).toBe(44);
    expect(view.getUint32(40, true)).toBe(0);
  });
});

describe('mixing channels down to one', () => {
  it('leaves a mono recording as it is', () => {
    const mono = new Float32Array([0.1, 0.2]);
    expect(mixToMono([mono])).toBe(mono);
  });

  it('averages stereo so a loud sound on one side is not doubled', () => {
    const mixed = mixToMono([new Float32Array([1, 0, 0.5]), new Float32Array([0, 1, 0.5])]);
    expect(Array.from(mixed)).toEqual([0.5, 0.5, 0.5]);
  });

  it('gives nothing for no channels', () => {
    expect(mixToMono([])).toHaveLength(0);
  });
});

describe('how long a recording may be', () => {
  it('stops short of the biggest track the repo accepts, so a kept recording is never refused for size', () => {
    const seconds = maxRecordingSeconds(MAX_TRACK_BYTES, RECORDING_SAMPLE_RATE);
    expect(seconds).toBe(814);
    const bytes = 44 + seconds * 2 * RECORDING_SAMPLE_RATE;
    expect(bytes).toBeLessThan(MAX_TRACK_BYTES);
    expect(MAX_TRACK_BYTES - bytes).toBeGreaterThan(4 * 2 * RECORDING_SAMPLE_RATE);
  });

  it('is never negative', () => {
    expect(maxRecordingSeconds(1000, RECORDING_SAMPLE_RATE)).toBe(0);
  });
});

describe('the name a kept recording is saved under', () => {
  it('carries the local date and time so each take is told apart', () => {
    expect(recordingFileName(new Date(2026, 11, 9, 14, 5))).toBe(
      'My recording 2026-12-09 14-05.wav',
    );
  });

  it('is accepted as a track name by the same rules an uploaded file meets', () => {
    const name = recordingFileName(new Date(2026, 0, 2, 3, 4));
    expect(kindOfFile(name)).toBe('tracks');
    expect(safeFileName(name, new Set())).toBe('my-recording-2026-01-02-03-04.wav');
  });
});

describe('which recording format the browser is asked for', () => {
  it('takes the first one the browser supports, Opus in WebM before the rest', () => {
    expect(pickRecorderMime(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderMime((t) => t.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
  });

  it('leaves the choice to the browser when none is on the list', () => {
    expect(pickRecorderMime(() => false)).toBeUndefined();
    expect(RECORDER_MIME_CANDIDATES.length).toBeGreaterThan(0);
  });
});
