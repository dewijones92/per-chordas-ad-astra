import { z } from 'zod';

export const SampleManifest = z.object({
  name: z.string(),
  author: z.string(),
  licence: z.string(),
  pitches: z.array(z.int()).min(1),
  layers: z.array(z.object({ name: z.string().min(1), velocity: z.int().min(1).max(127) })).min(1),
  file: z.string().includes('{pitch}').includes('{layer}'),
});
export type SampleManifest = z.infer<typeof SampleManifest>;

export interface SampleChoice {
  pitch: number;
  layer: string;
  rate: number;
}

export const LayerLevels = z.record(
  z.string().regex(/^\d{1,3}$/),
  z.record(z.string().min(1), z.number()),
);
export type LayerLevels = z.infer<typeof LayerLevels>;

const FULL_VELOCITY_UP_TO = 85;
const LOUDER_SHARE = 0.5;
const SOFTEST = 14;
const LOUDEST = 120;
const MIDDLE_VELOCITY = 80;
const LOUDNESS_CURVE = 1.7;
const NEXT_LAYER_FROM: readonly number[] = [56, 96];

function softened(velocity: number): number {
  const eased =
    velocity <= FULL_VELOCITY_UP_TO
      ? velocity
      : FULL_VELOCITY_UP_TO + (velocity - FULL_VELOCITY_UP_TO) * LOUDER_SHARE;
  return Math.min(LOUDEST, Math.max(SOFTEST, eased));
}

export function chooseSample(
  manifest: SampleManifest,
  pitch: number,
  velocity: number,
): SampleChoice {
  let nearest = manifest.pitches[0] ?? pitch;
  for (const p of manifest.pitches)
    if (Math.abs(p - pitch) < Math.abs(nearest - pitch)) nearest = p;
  const struck = softened(velocity);
  const step = NEXT_LAYER_FROM.filter((from) => struck >= from).length;
  const layer = manifest.layers[Math.min(step, manifest.layers.length - 1)]?.name ?? '';
  return { pitch: nearest, layer, rate: 2 ** ((pitch - nearest) / 12) };
}

export function sampleFile(manifest: SampleManifest, pitch: number, layer: string): string {
  return manifest.file.replace('{pitch}', String(pitch)).replace('{layer}', layer);
}

export function gainFor(velocity: number): number {
  return (softened(velocity) / MIDDLE_VELOCITY) ** LOUDNESS_CURVE;
}

export function levelGain(levels: LayerLevels | null, pitch: number, layer: string): number {
  return 10 ** ((levels?.[String(pitch)]?.[layer] ?? 0) / 20);
}
