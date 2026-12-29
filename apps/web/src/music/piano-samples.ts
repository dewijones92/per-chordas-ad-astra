import { z } from 'zod';
import type { PianoSamples, Room } from './piano-graph.ts';
import { LayerLevels, sampleFile, SampleManifest } from './samples.ts';

const SAMPLE_BASE = `${import.meta.env.BASE_URL}piano/`;

const PianoTuning = z.object({
  room: z.object({
    file: z.string().min(1),
    gain: z.number().positive(),
    sampleRate: z.number().positive(),
  }),
  levels: LayerLevels,
});
type PianoTuning = z.infer<typeof PianoTuning>;

const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<void>>();
const rooms = new Map<number, Promise<AudioBuffer>>();
const known: { manifest: SampleManifest | null; tuning: PianoTuning | null } = {
  manifest: null,
  tuning: null,
};
let manifestPromise: Promise<SampleManifest> | null = null;
let tuningPromise: Promise<PianoTuning> | null = null;

export const pianoSamples: PianoSamples = {
  manifest: () => known.manifest,
  levels: () => known.tuning?.levels ?? null,
  buffer: (file) => buffers.get(file),
};

export const samplesLoaded = (): number => buffers.size;

async function fetched(file: string): Promise<Response> {
  const response = await fetch(`${SAMPLE_BASE}${file}`);
  if (!response.ok) throw new Error(`${String(response.status)} ${file}`);
  return response;
}

export function loadManifest(): Promise<SampleManifest> {
  manifestPromise ??= fetched('manifest.json')
    .then((response) => response.json())
    .then((json: unknown) => {
      known.manifest = SampleManifest.parse(json);
      return known.manifest;
    })
    .catch((error: unknown) => {
      manifestPromise = null;
      throw error;
    });
  return manifestPromise;
}

function loadTuning(): Promise<PianoTuning> {
  tuningPromise ??= fetched('levels.json')
    .then((response) => response.json())
    .then((json: unknown) => {
      known.tuning = PianoTuning.parse(json);
      return known.tuning;
    })
    .catch((error: unknown) => {
      tuningPromise = null;
      throw error;
    });
  return tuningPromise;
}

export async function loadRoom(ctx: BaseAudioContext): Promise<Room> {
  const { room } = await loadTuning();
  let impulse = rooms.get(ctx.sampleRate);
  if (!impulse) {
    impulse = fetched(room.file)
      .then((response) => response.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .catch((error: unknown) => {
        rooms.delete(ctx.sampleRate);
        throw error;
      });
    rooms.set(ctx.sampleRate, impulse);
  }
  return { impulse: await impulse, gain: room.gain, sampleRate: room.sampleRate };
}

export async function loadLayer(
  ctx: BaseAudioContext,
  manifest: SampleManifest,
  layer: string,
  onLoaded?: () => void,
): Promise<void> {
  await Promise.all(
    manifest.pitches.map(async (pitch) => {
      const file = sampleFile(manifest, pitch, layer);
      if (buffers.has(file)) return;
      let pending = loading.get(file);
      if (!pending) {
        pending = fetched(file)
          .then((response) => response.arrayBuffer())
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            buffers.set(file, buffer);
          })
          .catch((error: unknown) => {
            loading.delete(file);
            throw error;
          });
        loading.set(file, pending);
      }
      await pending;
      onLoaded?.();
    }),
  );
}
