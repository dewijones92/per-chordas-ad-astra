import type { PedalMark, PedalMove } from './model.ts';

export interface PedalSpan {
  from: number;
  to: number;
}

export interface PlayedMeasure {
  measure: number;
  start: number;
  end: number;
  written: number;
}

export interface Ringing {
  pitch: number;
  startTick: number;
  soundEndTick: number;
}

const SAME_TICK = 1;
const MOVE_ORDER: Readonly<Record<PedalMove, number>> = { up: 0, change: 1, down: 2 };

export function pedalSpans(
  marks: readonly PedalMark[],
  played: readonly PlayedMeasure[],
): PedalSpan[] {
  const inOrder = [...marks].sort(
    (a, b) => a.measure - b.measure || a.tick - b.tick || MOVE_ORDER[a.move] - MOVE_ORDER[b.move],
  );
  const byMeasure = new Map<number, PedalMark[]>();
  for (const mark of inOrder)
    byMeasure.set(mark.measure, [...(byMeasure.get(mark.measure) ?? []), mark]);
  const isWrittenDownAt = (measure: number): boolean => {
    const before = inOrder.findLast((mark) => mark.measure < measure);
    return before !== undefined && before.move !== 'up';
  };

  const spans: PedalSpan[] = [];
  let since: number | null = null;
  const lift = (at: number) => {
    if (since !== null && at > since) spans.push({ from: since, to: at });
    since = null;
  };
  played.forEach((bar, i) => {
    const before = played[i - 1];
    if (before && bar.measure !== before.measure + 1) {
      lift(bar.start);
      if (isWrittenDownAt(bar.measure)) since = bar.start;
    }
    for (const mark of byMeasure.get(bar.measure) ?? []) {
      const at = bar.start + mark.tick - bar.written;
      if (mark.move !== 'down') lift(at);
      if (mark.move !== 'up') since ??= at;
    }
  });
  lift(played.at(-1)?.end ?? 0);
  return spans;
}

export function pedalledUntil(
  spans: readonly PedalSpan[],
  startTick: number,
  endTick: number,
): number {
  const holding = spans.find(
    (span) =>
      endTick >= span.from &&
      endTick < span.to &&
      (startTick >= span.from - SAME_TICK || endTick > span.from + SAME_TICK),
  );
  return holding?.to ?? endTick;
}

export function stopWhenStruckAgain(notes: readonly Ringing[]): void {
  const ringing = new Map<number, Ringing[]>();
  for (const note of notes) {
    const earlier = ringing.get(note.pitch) ?? [];
    const first = earlier[0];
    if (first && note.startTick - first.startTick <= SAME_TICK) {
      earlier.push(note);
      continue;
    }
    for (const old of earlier) {
      if (old.soundEndTick <= note.startTick) continue;
      note.soundEndTick = Math.max(note.soundEndTick, old.soundEndTick);
      old.soundEndTick = note.startTick;
    }
    ringing.set(note.pitch, [note]);
  }
}
