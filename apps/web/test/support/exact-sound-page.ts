import {
  parsePerformanceFile,
  renderPerformance,
  WRITTEN_RATE,
} from '../../src/music/performance-file.ts';
import { loadLayer, loadManifest, loadRoom, pianoSamples } from '../../src/music/piano-samples.ts';

export interface Sameness {
  correlation: number;
  loudnessDb: number;
  offsetMs: number;
}

const FARTHEST_SECONDS = 0.005;

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${String(response.status)} ${url}`);
  return response.arrayBuffer();
}

function compareAt(mine: Float32Array, wanted: Float32Array, offset: number): Sameness {
  let both = 0;
  let mineEnergy = 0;
  let wantedEnergy = 0;
  const until = Math.min(mine.length, wanted.length - offset);
  for (let i = Math.max(0, -offset); i < until; i++) {
    const a = mine[i] ?? 0;
    const b = wanted[i + offset] ?? 0;
    both += a * b;
    mineEnergy += a * a;
    wantedEnergy += b * b;
  }
  return {
    correlation: both / Math.sqrt(mineEnergy * wantedEnergy),
    loudnessDb: 10 * Math.log10(mineEnergy / wantedEnergy),
    offsetMs: (offset * 1000) / WRITTEN_RATE,
  };
}

function bestMatch(mine: Float32Array, wanted: Float32Array): Sameness {
  const farthest = Math.floor(FARTHEST_SECONDS * WRITTEN_RATE);
  let best = compareAt(mine, wanted, 0);
  for (let offset = -farthest; offset <= farthest; offset++) {
    const next = compareAt(mine, wanted, offset);
    if (next.correlation > best.correlation) best = next;
  }
  return best;
}

async function measureExactSound(
  performanceUrl: string,
  referenceUrl: string,
): Promise<Sameness[]> {
  const file = parsePerformanceFile(new Uint8Array(await fetchBytes(performanceUrl)));
  const ctx = new OfflineAudioContext(2, Math.ceil(file.seconds * WRITTEN_RATE), WRITTEN_RATE);
  const reference = await ctx.decodeAudioData(await fetchBytes(referenceUrl));
  const manifest = await loadManifest();
  const [room] = await Promise.all([
    loadRoom(ctx),
    ...manifest.layers.map((layer) => loadLayer(ctx, manifest, layer.name)),
  ]);
  renderPerformance(ctx, pianoSamples, room, file);
  const mine = await ctx.startRendering();
  return [0, 1].map((side) => bestMatch(mine.getChannelData(side), reference.getChannelData(side)));
}

Object.assign(globalThis, { measureExactSound });
