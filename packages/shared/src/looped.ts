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

export const LOOPED_MAX_GONE = 120;

export const LoopedGone = z.record(z.string().regex(LOOPED_KEY), z.int().nonnegative());
export type LoopedGone = z.output<typeof LoopedGone>;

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

function withoutGone(spans: LoopedSpans, gone: LoopedGone | undefined): LoopedSpans {
  if (gone === undefined) return spans;
  return Object.fromEntries(
    Object.entries(spans).filter(([key, span]) => {
      const at = gone[key];
      return at === undefined || span.last > at;
    }),
  );
}

export function mergeLoopedFiles(
  a: Record<string, LoopedSpans>,
  b: Record<string, LoopedSpans>,
  gone: Record<string, LoopedGone> = {},
): Record<string, LoopedSpans> {
  const merged: Record<string, LoopedSpans> = {};
  for (const file of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const left = a[file];
    const right = b[file];
    const tombstones = gone[file];
    merged[file] =
      left === undefined
        ? withoutGone(right ?? {}, tombstones)
        : right === undefined
          ? withoutGone(left, tombstones)
          : mergeLooped(withoutGone(left, tombstones), withoutGone(right, tombstones));
  }
  return merged;
}

function mergeGone(a: LoopedGone, b: LoopedGone): LoopedGone {
  const merged: LoopedGone = { ...a };
  for (const [key, at] of Object.entries(b)) merged[key] = Math.max(at, merged[key] ?? 0);
  const entries = Object.entries(merged);
  if (entries.length <= LOOPED_MAX_GONE) return merged;
  entries.sort(([ka, a2], [kb, b2]) => b2 - a2 || (ka < kb ? -1 : ka > kb ? 1 : 0));
  return Object.fromEntries(entries.slice(0, LOOPED_MAX_GONE));
}

export function mergeLoopedGoneFiles(
  a: Record<string, LoopedGone>,
  b: Record<string, LoopedGone>,
): Record<string, LoopedGone> {
  const merged: Record<string, LoopedGone> = {};
  for (const file of new Set([...Object.keys(a), ...Object.keys(b)])) {
    merged[file] = mergeGone(a[file] ?? {}, b[file] ?? {});
  }
  return merged;
}

export function retireLooped(
  gone: Record<string, LoopedGone>,
  file: string,
  keys: readonly string[],
  at: number,
): Record<string, LoopedGone> {
  if (keys.length === 0) return gone;
  const stamped = Object.fromEntries(keys.map((key) => [key, at]));
  return { ...gone, [file]: mergeGone(gone[file] ?? {}, stamped) };
}
