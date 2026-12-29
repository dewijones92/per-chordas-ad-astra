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
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const room = ctx.createConvolver();
  const sides = new Map<number, GainNode>();
  out.gain.value = settings.level;
  dry.gain.value = 1;
  wet.gain.value = 0;
  room.normalize = false;
  dry.connect(out);
  dry.connect(room);
  room.connect(wet);
  wet.connect(out);

  const sideBus = (pitch: number): GainNode => {
    const side = sideOf(pitch);
    const known = sides.get(side);
    if (known) return known;
    const bus = ctx.createGain();
    const split = ctx.createChannelSplitter(2);
    const left = ctx.createGain();
    const right = ctx.createGain();
    const join = ctx.createChannelMerger(2);
    bus.gain.value = 1;
    bus.channelCount = 2;
    bus.channelCountMode = 'explicit';
    left.gain.value = 1 - side * SIDE_SHARE;
    right.gain.value = 1 + side * SIDE_SHARE;
    bus.connect(split);
    split.connect(left, 0);
    split.connect(right, 1);
    left.connect(join, 0, 0);
    right.connect(join, 0, 1);
    join.connect(dry);
    sides.set(side, bus);
    return bus;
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
    gain.connect(sideBus(pitch));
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

export type GainPoint = readonly [seconds: number, gain: number];

function gainAt(points: readonly GainPoint[], seconds: number): number {
  const next = points.findIndex(([at]) => at > seconds);
  const before = points[next - 1];
  const after = points[next];
  if (!before || !after) return 1;
  const share = (seconds - before[0]) / (after[0] - before[0]);
  return before[1] + (after[1] - before[1]) * share;
}

export function followGain(
  param: AudioParam,
  points: readonly GainPoint[],
  from: number,
  at: number,
): void {
  param.cancelScheduledValues(at);
  param.setValueAtTime(gainAt(points, from), at);
  points.forEach(([seconds, gain], i) => {
    if (seconds <= from) return;
    const when = at + seconds - from;
    if (i === 0) param.setValueAtTime(gain, when);
    else param.linearRampToValueAtTime(gain, when);
  });
}
