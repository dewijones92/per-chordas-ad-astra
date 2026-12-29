import { chooseSample, gainFor, levelGain, sampleFile } from './samples.ts';
import type { LayerLevels, SampleManifest } from './samples.ts';
import { heardShare, releaseFor, type Sounding } from './strikes.ts';

export interface PianoSamples {
  manifest: () => SampleManifest | null;
  levels: () => LayerLevels | null;
  buffer: (file: string) => AudioBuffer | undefined;
}

export interface Voice extends Sounding {
  source: AudioScheduledSourceNode;
  gain: GainNode;
  peak: number;
  unplug: () => void;
}

export interface Room {
  impulse: AudioBuffer;
  gain: number;
  sampleRate: number;
}

export interface PianoGraph {
  out: GainNode;
  strike: (pitch: number, velocity: number, start: number, end: number | null) => Voice;
  setRoom: (room: Room) => void;
}

export const NODES_PER_VOICE = 3;

const MIDDLE_KEY = 60;
const KEYS_PER_SIDE = 60;
const WIDEST = 0.35;
const SIDE_SHARE = 0.5;
const FADE_STEPS = 12;
const SYNTH_ATTACK_SECONDS = 0.005;
const SYNTH_DECAY = 0.4;
const SYNTH_PEAK = 0.35;
const SYNTH_HELD = 0.12;

export function sideOf(pitch: number): number {
  return Math.max(-WIDEST, Math.min(WIDEST, (pitch - MIDDLE_KEY) / KEYS_PER_SIDE));
}

export function roomGain(wet: number, room: Omit<Room, 'impulse'>, playedAt: number): number {
  return (wet * room.gain * room.sampleRate) / playedAt;
}

function fadeFrom(param: AudioParam, level: number, at: number, seconds: number): void {
  param.setValueAtTime(level, at);
  for (let step = 1; step <= FADE_STEPS; step++) {
    const left = 1 - step / FADE_STEPS;
    param.linearRampToValueAtTime(level * left ** 2, at + (seconds * step) / FADE_STEPS);
  }
}

export function fadeOut(voice: Voice, at: number, seconds: number): void {
  const isSilent = voice.start >= at;
  const level = voice.peak * heardShare(voice, at);
  voice.gain.gain.cancelScheduledValues(at);
  if (!isSilent) fadeFrom(voice.gain.gain, level, at, seconds);
  voice.end = Math.min(voice.end, at);
  voice.release = seconds;
  voice.stopAt = isSilent ? at : at + seconds;
  try {
    voice.source.stop(voice.stopAt);
  } catch (error) {
    console.info('dewidebug play-along voice already stopped', { error: String(error) });
  }
}

export function makePianoGraph(
  ctx: BaseAudioContext,
  samples: PianoSamples,
  settings: { room: number; level: number },
): PianoGraph {
  const out = ctx.createGain();
  const wet = ctx.createGain();
  const room = ctx.createConvolver();
  const middle = ctx.createGain();
  const side = ctx.createGain();
  const lessOnTheLeft = ctx.createGain();
  const both = ctx.createChannelMerger(2);
  out.gain.value = settings.level;
  wet.gain.value = 0;
  middle.gain.value = 1;
  side.gain.value = 1;
  lessOnTheLeft.gain.value = -1;
  for (const mono of [middle, side]) {
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
  }
  room.normalize = false;
  middle.connect(both, 0, 0);
  middle.connect(both, 0, 1);
  side.connect(lessOnTheLeft);
  lessOnTheLeft.connect(both, 0, 0);
  side.connect(both, 0, 1);
  both.connect(out);
  both.connect(room);
  room.connect(wet);
  wet.connect(out);

  const place = (gain: GainNode, pitch: number): (() => void) => {
    gain.connect(middle);
    const share = sideOf(pitch) * SIDE_SHARE;
    if (share === 0)
      return () => {
        gain.disconnect();
      };
    const toTheSide = ctx.createGain();
    toTheSide.gain.value = share;
    gain.connect(toTheSide);
    toTheSide.connect(side);
    return () => {
      gain.disconnect();
      toTheSide.disconnect();
    };
  };

  const sampled = (pitch: number, velocity: number) => {
    const manifest = samples.manifest();
    if (!manifest) return null;
    const choice = chooseSample(manifest, pitch, velocity);
    for (const layer of [choice.layer, ...manifest.layers.map((l) => l.name)]) {
      const buffer = samples.buffer(sampleFile(manifest, choice.pitch, layer));
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = choice.rate;
      return {
        source,
        peak: gainFor(velocity) * levelGain(samples.levels(), pitch, layer),
        seconds: buffer.duration / choice.rate,
      };
    }
    return null;
  };

  const synth = (pitch: number, velocity: number, start: number, gain: GainNode) => {
    const source = ctx.createOscillator();
    const shape = ctx.createGain();
    source.type = 'triangle';
    source.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
    shape.gain.setValueAtTime(0, start);
    shape.gain.linearRampToValueAtTime(SYNTH_PEAK, start + SYNTH_ATTACK_SECONDS);
    shape.gain.setTargetAtTime(SYNTH_HELD, start + SYNTH_ATTACK_SECONDS, SYNTH_DECAY);
    source.connect(shape);
    shape.connect(gain);
    return { source, peak: gainFor(velocity) };
  };

  const strike: PianoGraph['strike'] = (pitch, velocity, start, end) => {
    const gain = ctx.createGain();
    const unplug = place(gain, pitch);
    const found = sampled(pitch, velocity);
    if (found) found.source.connect(gain);
    const { source, peak } = found ?? synth(pitch, velocity, start, gain);
    const longest = found?.seconds ?? Infinity;
    const wanted = releaseFor(end === null ? 0 : end - start);
    const sounds = end === null ? Infinity : Math.min(end - start + wanted, longest);
    const release = Math.min(wanted, sounds);
    const voice: Voice = {
      source,
      gain,
      peak,
      level: gainFor(velocity),
      start,
      end: start + sounds - release,
      release,
      stopAt: start + sounds,
      unplug,
    };
    gain.gain.setValueAtTime(peak, start);
    if (end !== null) fadeFrom(gain.gain, peak, voice.end, release);
    source.start(start);
    if (end !== null) source.stop(voice.stopAt);
    return voice;
  };

  return {
    out,
    strike,
    setRoom: (heard) => {
      room.buffer = heard.impulse;
      wet.gain.value = roomGain(settings.room, heard, ctx.sampleRate);
    },
  };
}
