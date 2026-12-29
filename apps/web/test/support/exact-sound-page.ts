import { CEILING_KNEE, makeCeiling } from '../../src/music/ceiling.ts';
import {
  parsePerformanceFile,
  renderPerformance,
  WRITTEN_RATE,
} from '../../src/music/performance-file.ts';
import type { PianoSamples } from '../../src/music/piano-graph.ts';
import { loadLayer, loadManifest, loadRoom, pianoSamples } from '../../src/music/piano-samples.ts';
import { makeExactDesk, makeSoundDesk } from '../../src/music/sound-desk.ts';

interface Sameness {
  correlation: number;
  loudnessDb: number;
  offsetMs: number;
}

interface Measured {
  sides: Sameness[];
  musicSeconds: number;
  renderSeconds: number;
}

interface CeilingHeard {
  mostChangedBelow: number;
  loudest: number;
}

const FARTHEST_SECONDS = 0.005;
const LOUDEST_TRIED = 3;
const FAR_TOO_LOUD = 50;
const BIG_CHORD = [36, 43, 48, 52, 55, 60, 64, 67, 72, 76, 79, 84];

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

async function measureExactSound(performanceUrl: string, referenceUrl: string): Promise<Measured> {
  const file = parsePerformanceFile(new Uint8Array(await fetchBytes(performanceUrl)));
  const ctx = new OfflineAudioContext(2, Math.ceil(file.seconds * WRITTEN_RATE), WRITTEN_RATE);
  const reference = await ctx.decodeAudioData(await fetchBytes(referenceUrl));
  const manifest = await loadManifest();
  const [room] = await Promise.all([
    loadRoom(ctx),
    ...manifest.layers.map((layer) => loadLayer(ctx, manifest, layer.name)),
  ]);
  renderPerformance(ctx, pianoSamples, room, file);
  const started = performance.now();
  const mine = await ctx.startRendering();
  return {
    sides: [0, 1].map((side) =>
      bestMatch(mine.getChannelData(side), reference.getChannelData(side)),
    ),
    musicSeconds: file.seconds,
    renderSeconds: (performance.now() - started) / 1000,
  };
}

async function measureCeiling(): Promise<CeilingHeard> {
  const ctx = new OfflineAudioContext(1, WRITTEN_RATE, WRITTEN_RATE);
  const given = ctx.createBuffer(1, WRITTEN_RATE, WRITTEN_RATE);
  const levels = given.getChannelData(0);
  for (let i = 0; i < levels.length; i++)
    levels[i] = LOUDEST_TRIED * Math.sin(i) * (i / levels.length);
  const source = ctx.createBufferSource();
  const ceiling = makeCeiling(ctx);
  source.buffer = given;
  source.connect(ceiling.input);
  ceiling.output.connect(ctx.destination);
  source.start();
  const heard = (await ctx.startRendering()).getChannelData(0);
  let mostChangedBelow = 0;
  let loudest = 0;
  levels.forEach((level, i) => {
    const now = heard[i] ?? Number.NaN;
    loudest = Math.max(loudest, Math.abs(now));
    if (Math.abs(level) <= CEILING_KNEE)
      mostChangedBelow = Math.max(mostChangedBelow, Math.abs(now - level));
  });
  return { mostChangedBelow, loudest };
}

async function loudestOfBigChord(desk: 'exact' | 'score'): Promise<number> {
  const ctx = new OfflineAudioContext(2, WRITTEN_RATE, WRITTEN_RATE);
  const tone = ctx.createBuffer(1, WRITTEN_RATE, WRITTEN_RATE);
  tone.getChannelData(0).forEach((_, i, wave) => {
    wave[i] = Math.sin((2 * Math.PI * 261.6 * i) / WRITTEN_RATE);
  });
  const samples: PianoSamples = {
    manifest: () => ({
      name: 'tone',
      author: '',
      licence: '',
      pitches: [60],
      layers: [{ name: 'mf', velocity: 80 }],
      file: '{pitch}-{layer}',
    }),
    levels: () => null,
    buffer: () => tone,
  };
  const { piano } =
    desk === 'exact'
      ? makeExactDesk(ctx, samples, { room: 0, level: FAR_TOO_LOUD, limiter: [] })
      : makeSoundDesk(ctx, samples, FAR_TOO_LOUD);
  for (const pitch of BIG_CHORD) piano.strike(pitch, 127, 0, 0.9);
  const heard = await ctx.startRendering();
  return Math.max(
    ...[0, 1].map((side) =>
      heard.getChannelData(side).reduce((most, level) => Math.max(most, Math.abs(level)), 0),
    ),
  );
}

async function measureBigChord(): Promise<{ exact: number; score: number }> {
  return { exact: await loudestOfBigChord('exact'), score: await loudestOfBigChord('score') };
}

Object.assign(globalThis, { measureExactSound, measureCeiling, measureBigChord });
