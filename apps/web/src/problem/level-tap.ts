import { CEILING_KNEE } from '../music/ceiling.ts';

const HELD_SAMPLES = 32_768;
const SIDES = 2;
const BLOCKS_PER_SECOND = 100;

export interface Level {
  loudest: number;
  ceilingReached: number;
}

export const louder = (one: Level, other: Level): Level => ({
  loudest: Math.max(one.loudest, other.loudest),
  ceilingReached: one.ceilingReached + other.ceilingReached,
});

export function levelOf(samples: Float32Array, blockLength: number): Level {
  let loudest = 0;
  let ceilingReached = 0;
  for (let from = 0; from < samples.length; from += blockLength) {
    let block = 0;
    const to = Math.min(samples.length, from + blockLength);
    for (let i = from; i < to; i++) block = Math.max(block, Math.abs(samples[i] ?? 0));
    loudest = Math.max(loudest, block);
    if (block >= CEILING_KNEE) ceilingReached += 1;
  }
  return { loudest, ceilingReached };
}

export class LevelTap {
  private readonly splitter: ChannelSplitterNode;
  private readonly sides: AnalyserNode[];
  private readonly heard = new Float32Array(HELD_SAMPLES);
  private readonly blockLength: number;
  private lookedAt: number;
  private level: Level = { loudest: 0, ceilingReached: 0 };

  constructor(readonly output: AudioNode) {
    const ctx = output.context;
    this.lookedAt = ctx.currentTime;
    this.blockLength = Math.max(1, Math.round(ctx.sampleRate / BLOCKS_PER_SECOND));
    this.splitter = ctx.createChannelSplitter(SIDES);
    this.sides = Array.from({ length: SIDES }, (_, side) => {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = HELD_SAMPLES;
      this.splitter.connect(analyser, side);
      return analyser;
    });
    output.connect(this.splitter);
  }

  look(): void {
    const { currentTime, sampleRate } = this.output.context;
    const fresh = Math.min(HELD_SAMPLES, Math.round((currentTime - this.lookedAt) * sampleRate));
    if (fresh <= 0) return;
    this.lookedAt = currentTime;
    for (const side of this.sides) {
      side.getFloatTimeDomainData(this.heard);
      const heard = levelOf(this.heard.subarray(HELD_SAMPLES - fresh), this.blockLength);
      this.level = louder(this.level, heard);
    }
  }

  take(): Level {
    const { level } = this;
    this.level = { loudest: 0, ceilingReached: 0 };
    return level;
  }

  remove(): void {
    this.splitter.disconnect();
    try {
      this.output.disconnect(this.splitter);
    } catch (error) {
      console.info('dewidebug problem recording let go of a sound that had already ended', {
        error: String(error),
      });
    }
  }
}
