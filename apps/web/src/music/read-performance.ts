import type { PerformanceFile } from '@pcaa/shared';
import { api } from '../api/client.ts';
import { readScore } from './load.ts';
import { parsePerformanceFile } from './performance-file.ts';
import { buildPerformance } from './performance.ts';
import { noteWrittenKey } from './written-keys.ts';

export async function readPerformance(pieceId: string, file: string) {
  const bytes = await api.readFile(pieceId, file);
  const started = window.performance.now();
  const { score, text } = readScore(bytes);
  noteWrittenKey(pieceId, file, score);
  const perf = buildPerformance(score);
  console.info('dewidebug play-along parsed', {
    file,
    format: score.format,
    version: score.version,
    staves: score.staves.map((s) => s.name),
    bars: score.measures.length,
    played: perf.bars.length,
    notes: perf.notes.length,
    pedals: score.pedals.length,
    seconds: Math.round(perf.duration),
    ms: Math.round(window.performance.now() - started),
    warnings: perf.warnings,
  });
  return { perf, score, text };
}

export async function readPlayedNotes(
  pieceId: string,
  file: string,
): Promise<PerformanceFile | null> {
  try {
    const played = parsePerformanceFile(await api.readFile(pieceId, file));
    console.info('dewidebug listen performance read', {
      file,
      origin: played.origin,
      notes: played.notes.length,
      seconds: Math.round(played.seconds),
    });
    return played;
  } catch (error) {
    console.warn('dewidebug listen performance unusable; the score is played instead', {
      pieceId,
      file,
      error: String(error),
    });
    return null;
  }
}
