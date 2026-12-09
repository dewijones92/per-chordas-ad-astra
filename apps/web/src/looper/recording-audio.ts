export const RECORDING_SAMPLE_RATE = 32_000;
export const MIN_RECORDING_SECONDS = 0.2;

const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;
const SAFETY_MARGIN_SECONDS = 5;

export const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
] as const;

export function maxRecordingSeconds(maxBytes: number, sampleRate: number): number {
  const wholeSeconds = Math.floor((maxBytes - WAV_HEADER_BYTES) / (BYTES_PER_SAMPLE * sampleRate));
  return Math.max(0, wholeSeconds - SAFETY_MARGIN_SECONDS);
}

export function pickRecorderMime(isSupported: (type: string) => boolean): string | undefined {
  return RECORDER_MIME_CANDIDATES.find((type) => isSupported(type));
}

export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0];
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mixed = new Float32Array(first.length);
  for (const channel of channels) {
    channel.forEach((value, i) => {
      mixed[i] = (mixed[i] ?? 0) + value;
    });
  }
  mixed.forEach((value, i) => {
    mixed[i] = value / channels.length;
  });
  return mixed;
}

export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, 8 * BYTES_PER_SAMPLE, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(
      WAV_HEADER_BYTES + i * BYTES_PER_SAMPLE,
      Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff),
      true,
    );
  });
  return buffer;
}

export function recordingFileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `My recording ${day} ${two(now.getHours())}-${two(now.getMinutes())}.wav`;
}
