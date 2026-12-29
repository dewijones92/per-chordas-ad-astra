import { makeCeiling } from './ceiling.ts';
import { GainLine, type GainPoint } from './gain-line.ts';
import { makePianoGraph, type PianoGraph, type PianoSamples } from './piano-graph.ts';

export interface ExactSound {
  room: number;
  level: number;
  limiter: readonly GainPoint[];
}

export interface SoundDesk {
  clicks: AudioNode;
  output: AudioNode;
  piano: PianoGraph;
  follow: (from: number, at: number, transpose: number) => void;
  steady: (at: number) => void;
  unplug: () => void;
}

const MASTER = 0.8;
const STEADY_SHARE = 0.8;
const MOVED_KEY_SHARE = 0.8;
const ROOM = 0.2;
const LIMIT_FROM_DB = -4;
const LIMIT_RATIO = 20;
const LIMIT_ATTACK_SECONDS = 0.003;
const LIMIT_RELEASE_SECONDS = 0.25;
const MAKEUP_POWER = 0.6;

export function limiterMakeup(thresholdDb: number, ratio: number): number {
  const fullRangeDb = thresholdDb * (1 - 1 / ratio);
  return 10 ** ((-fullRangeDb * MAKEUP_POWER) / 20);
}

export function makeExactDesk(
  ctx: BaseAudioContext,
  samples: PianoSamples,
  sound: ExactSound,
): SoundDesk {
  const piano = makePianoGraph(ctx, samples, sound);
  const limiter = ctx.createGain();
  const line = new GainLine(limiter.gain);
  const ceiling = makeCeiling(ctx);
  const lowest = sound.limiter.reduce((least, [, gain]) => Math.min(least, gain), 1);
  limiter.gain.value = 1;
  piano.out.connect(limiter);
  limiter.connect(ceiling.input);
  ceiling.output.connect(ctx.destination);
  return {
    clicks: limiter,
    output: ceiling.output,
    piano,
    follow: (from, at, transpose) => {
      const share = transpose === 0 ? 1 : MOVED_KEY_SHARE;
      line.follow(sound.limiter, from, at, ctx.currentTime, share);
    },
    steady: (at) => {
      line.hold(lowest * STEADY_SHARE, at, ctx.currentTime);
    },
    unplug: () => {
      ceiling.output.disconnect();
    },
  };
}

export function makeSoundDesk(
  ctx: BaseAudioContext,
  samples: PianoSamples,
  level: number,
): SoundDesk {
  const piano = makePianoGraph(ctx, samples, { room: ROOM, level });
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  const ceiling = makeCeiling(ctx);
  master.gain.value = MASTER / limiterMakeup(LIMIT_FROM_DB, LIMIT_RATIO);
  limiter.threshold.value = LIMIT_FROM_DB;
  limiter.knee.value = 0;
  limiter.ratio.value = LIMIT_RATIO;
  limiter.attack.value = LIMIT_ATTACK_SECONDS;
  limiter.release.value = LIMIT_RELEASE_SECONDS;
  piano.out.connect(master);
  master.connect(limiter);
  limiter.connect(ceiling.input);
  ceiling.output.connect(ctx.destination);
  return {
    clicks: master,
    output: ceiling.output,
    piano,
    follow: () => undefined,
    steady: () => undefined,
    unplug: () => {
      ceiling.output.disconnect();
    },
  };
}
