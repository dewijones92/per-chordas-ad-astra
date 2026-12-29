import { isGuitarName } from './file-check.ts';
import type { ScoreModel, ScorePart } from './model.ts';

export interface Struck {
  pitch: number;
  startTick: number;
  endTick: number;
}

export const INNER_NOTE_SHARE = 0.85;
export const LEFT_HAND_SHARE = 0.82;

const SAME_TICK = 1;

export function voicedParts(score: Pick<ScoreModel, 'parts' | 'notes'>): ReadonlySet<ScorePart> {
  const written = new Set(score.notes.filter((n) => n.velocity !== undefined).map((n) => n.staff));
  return new Set(
    score.parts.filter(
      (part) =>
        part.staves.length === 2 &&
        part.tab !== true &&
        !isGuitarName(`${part.instrument ?? ''} ${part.name}`) &&
        !part.staves.some((staff) => written.has(staff)),
    ),
  );
}

export function tuneOf<T extends Struck>(rightHand: readonly T[]): ReadonlySet<T> {
  const tune = new Set<T>();
  let held: T[] = [];
  let i = 0;
  while (i < rightHand.length) {
    const at = rightHand[i]?.startTick ?? 0;
    const struck: T[] = [];
    for (let n = rightHand[i]; n && n.startTick <= at + SAME_TICK; n = rightHand[i]) {
      struck.push(n);
      i += 1;
    }
    held = [...held.filter((h) => h.endTick > at + SAME_TICK), ...struck];
    const top = Math.max(...held.map((h) => h.pitch));
    for (const n of struck) if (n.pitch >= top) tune.add(n);
  }
  return tune;
}
