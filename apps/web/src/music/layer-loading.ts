import { sampleFile, type SampleManifest } from './samples.ts';

export type LayerLoadDecision = 'none' | 'wait' | 'start';

export function middleLayerName(manifest: SampleManifest): string {
  return manifest.layers[Math.floor(manifest.layers.length / 2)]?.name ?? '';
}

export function layersStillToLoad(
  manifest: SampleManifest,
  isLoaded: (file: string) => boolean,
): string[] {
  const middle = middleLayerName(manifest);
  return manifest.layers
    .map((layer) => layer.name)
    .filter(
      (name) =>
        name !== middle &&
        manifest.pitches.some((pitch) => !isLoaded(sampleFile(manifest, pitch, name))),
    );
}

export function layerLoadDecision(layersLeft: number, busy: boolean): LayerLoadDecision {
  if (layersLeft === 0) return 'none';
  return busy ? 'wait' : 'start';
}
