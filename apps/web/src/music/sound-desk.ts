import {
  followGain,
  makePianoGraph,
  type GainPoint,
  type PianoGraph,
  type PianoSamples,
} from './piano-graph.ts';

export interface ExactSound {
  room: number;
  level: number;
  limiter: readonly GainPoint[];
}

export interface SoundDesk {
  clicks: AudioNode;
  piano: PianoGraph;
  follow: (from: number, at: number) => void;
  steady: (at: number) => void;
  unplug: () => void;
}

const MASTER = 0.8;
const STEADY_SHARE = 0.8;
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
  const lowest = sound.limiter.reduce((least, [, gain]) => Math.min(least, gain), 1);
  limiter.gain.value = 1;
  piano.out.connect(limiter);
  limiter.connect(ctx.destination);
  return {
    clicks: limiter,
    piano,
    follow: (from, at) => {
      followGain(limiter.gain, sound.limiter, from, at);
    },
    steady: (at) => {
      limiter.gain.cancelScheduledValues(at);
      limiter.gain.setValueAtTime(lowest * STEADY_SHARE, at);
    },
    unplug: () => {
      limiter.disconnect();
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
  master.gain.value = MASTER / limiterMakeup(LIMIT_FROM_DB, LIMIT_RATIO);
  limiter.threshold.value = LIMIT_FROM_DB;
  limiter.knee.value = 0;
  limiter.ratio.value = LIMIT_RATIO;
  limiter.attack.value = LIMIT_ATTACK_SECONDS;
  limiter.release.value = LIMIT_RELEASE_SECONDS;
  piano.out.connect(master);
  master.connect(limiter);
  limiter.connect(ctx.destination);
  return {
    clicks: master,
    piano,
    follow: () => undefined,
    steady: () => undefined,
    unplug: () => {
      limiter.disconnect();
    },
  };
}
