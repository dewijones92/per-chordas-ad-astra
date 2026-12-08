import { z } from 'zod';
import { PLAY_ALONG_MAX_SPEED } from './prefs.ts';

export const LOOPED_MAX_SPANS = 60;
export const LOOPED_MERGE_CEILING = 120;
export const LOOPED_MAX_COUNT = 99_999;
const written = z.int().min(0).max(99_999);

export const LoopedRange = z.object({
  from: written,
  to: written,
  fromBeat: z.int().min(0).max(63).optional(),
  toBeat: z.int().min(1).max(64).optional(),
  bars: z.int().min(1).max(99_999),
});
export type LoopedRange = z.output<typeof LoopedRange>;

export const LOOPED_KEY = /^\d{1,5}\.\d{1,2}-\d{1,5}\.\d{1,2}x\d{1,5}$/;

export function loopedKey(range: LoopedRange): string {
  return `${String(range.from)}.${String(range.fromBeat ?? 0)}-${String(range.to)}.${String(range.toBeat ?? 0)}x${String(range.bars)}`;
}

export const LoopedSpan = z.object({
  range: LoopedRange,
  passes: z.int().min(1).max(LOOPED_MAX_COUNT),
  top: z.number().min(0).max(PLAY_ALONG_MAX_SPEED),
  last: z.int().nonnegative(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dayPasses: z.int().min(0).max(LOOPED_MAX_COUNT),
});
export type LoopedSpan = z.output<typeof LoopedSpan>;

export const LoopedSpans = z.record(z.string().regex(LOOPED_KEY), LoopedSpan);
export type LoopedSpans = z.output<typeof LoopedSpans>;

function mergeSpan(a: LoopedSpan, b: LoopedSpan): LoopedSpan {
  const sameDay = a.day === b.day;
  const laterDay = a.day > b.day ? a : b;
  return {
    range: a.range,
    passes: Math.max(a.passes, b.passes),
    top: Math.max(a.top, b.top),
    last: Math.max(a.last, b.last),
    day: laterDay.day,
    dayPasses: sameDay ? Math.max(a.dayPasses, b.dayPasses) : laterDay.dayPasses,
  };
}

export function mergeLooped(a: LoopedSpans, b: LoopedSpans): LoopedSpans {
  const merged: LoopedSpans = { ...a };
  for (const [key, span] of Object.entries(b)) {
    const current = merged[key];
    merged[key] = current === undefined ? span : mergeSpan(current, span);
  }
  const entries = Object.entries(merged);
  if (entries.length <= LOOPED_MERGE_CEILING) return merged;
  entries.sort(([ka, a2], [kb, b2]) => b2.last - a2.last || (ka < kb ? -1 : ka > kb ? 1 : 0));
  return Object.fromEntries(entries.slice(0, LOOPED_MERGE_CEILING));
}

export function mergeLoopedFiles(
  a: Record<string, LoopedSpans>,
  b: Record<string, LoopedSpans>,
): Record<string, LoopedSpans> {
  const merged: Record<string, LoopedSpans> = { ...a };
  for (const [file, spans] of Object.entries(b)) {
    const current = merged[file];
    merged[file] = current === undefined ? spans : mergeLooped(current, spans);
  }
  return merged;
}
