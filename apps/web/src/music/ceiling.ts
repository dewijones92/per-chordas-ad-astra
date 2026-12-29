export interface Ceiling {
  input: AudioNode;
  output: AudioNode;
}

export const CEILING_KNEE = 0.95;
export const CEILING_REACH = 4;

const STEPS_PER_SIDE = 5120;

export function underTheCeiling(level: number): number {
  const size = Math.abs(level);
  if (size <= CEILING_KNEE) return level;
  const room = 1 - CEILING_KNEE;
  return Math.sign(level) * (CEILING_KNEE + room * Math.tanh((size - CEILING_KNEE) / room));
}

export function ceilingCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2 * STEPS_PER_SIDE + 1);
  for (let step = 1; step <= STEPS_PER_SIDE; step++) {
    const heard = underTheCeiling((step * CEILING_REACH) / STEPS_PER_SIDE);
    curve[STEPS_PER_SIDE + step] = heard;
    curve[STEPS_PER_SIDE - step] = -heard;
  }
  return curve;
}

export function makeCeiling(ctx: BaseAudioContext): Ceiling {
  const input = ctx.createGain();
  const output = ctx.createWaveShaper();
  input.gain.value = 1 / CEILING_REACH;
  output.curve = ceilingCurve();
  output.oversample = 'none';
  input.connect(output);
  return { input, output };
}
