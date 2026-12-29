import { PerformanceFile } from '@pcaa/shared';
import type { PerfNote, Performance } from './performance.ts';
import type { PianoSamples, Room } from './piano-graph.ts';
import { makeExactDesk } from './sound-desk.ts';

export const WRITTEN_RATE = 44_100;

const onTheGrid = (seconds: number): number => Math.round(seconds * WRITTEN_RATE) / WRITTEN_RATE;

export function parsePerformanceFile(bytes: Uint8Array): PerformanceFile {
  return PerformanceFile.parse(JSON.parse(new TextDecoder().decode(bytes)));
}

function strikeOf([start, end, pitch, velocity]: PerformanceFile['notes'][number]): PerfNote {
  return { pitch, start: onTheGrid(start), end, velocity, staff: 0, bar: 0, grace: false };
}

export function performanceOfFile(file: PerformanceFile): Performance {
  const notes = file.notes.map(strikeOf);
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const pitches = notes.map((n) => n.pitch);
  return {
    title: file.title,
    notes,
    bars: [],
    clicks: [],
    staves: [],
    duration: file.seconds,
    lowest: Math.min(...pitches),
    highest: Math.max(...pitches),
    keyFifths: 0,
    keyMinor: false,
    baseBpm: null,
    warnings: [],
  };
}

export function renderPerformance(
  ctx: BaseAudioContext,
  samples: PianoSamples,
  room: Room,
  file: PerformanceFile,
): void {
  const desk = makeExactDesk(ctx, samples, file);
  desk.piano.setRoom(room);
  desk.follow(0, 0, 0);
  for (const { pitch, velocity, start, end } of performanceOfFile(file).notes) {
    const { source, unplug } = desk.piano.strike(pitch, velocity, start, end);
    source.onended = unplug;
  }
}
