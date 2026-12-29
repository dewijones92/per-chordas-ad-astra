import { isGuitarName } from './file-check.ts';
import type { ScoreModel, ScorePart } from './model.ts';

export interface Struck {
  pitch: number;
  start: number;
  end: number;
}

const SAME_MOMENT_SECONDS = 0.001;

export function hasOwnLoudness(
  score: Pick<ScoreModel, 'notes'>,
  staves: readonly number[],
): boolean {
  const written = new Set<number>();
  for (const n of score.notes)
    if (n.velocity !== undefined && staves.includes(n.staff)) written.add(n.velocity);
  return written.size > 1;
}

export function isPianoPart(part: ScorePart): boolean {
  return (
    part.staves.length === 2 &&
    part.tab !== true &&
    !isGuitarName(`${part.instrument ?? ''} ${part.name}`)
  );
}

export function tuneOf<T extends Struck>(rightHand: readonly T[]): ReadonlySet<T> {
  const tune = new Set<T>();
  let held: T[] = [];
  let i = 0;
  while (i < rightHand.length) {
    const at = rightHand[i]?.start ?? 0;
    const struck: T[] = [];
    for (let n = rightHand[i]; n && n.start <= at + SAME_MOMENT_SECONDS; n = rightHand[i]) {
      struck.push(n);
      i += 1;
    }
    held = [...held.filter((h) => h.end > at + SAME_MOMENT_SECONDS), ...struck];
    const top = Math.max(...held.map((h) => h.pitch));
    for (const n of struck) if (n.pitch >= top) tune.add(n);
  }
  return tune;
}
