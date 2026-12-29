import type { MusicRef, PieceKey } from '@pcaa/shared';
import { transposeFifths } from './keys.ts';
import type { ScoreModel } from './model.ts';

export interface WrittenKey extends PieceKey {
  changes: boolean;
}

export interface KeyStory {
  played: PieceKey;
  from: PieceKey;
  keysMoved: number;
  isOriginalKnown: boolean;
}

const OCTAVE = 12;
const HALFWAY = 6;
const FIFTH = 7;
const A = 9;

function tonicOf(key: PieceKey): number {
  return (((key.fifths * FIFTH + (key.minor ? A : 0)) % OCTAVE) + OCTAVE) % OCTAVE;
}

function nearestShift(from: number, to: number): number {
  return ((((to - from) % OCTAVE) + OCTAVE + HALFWAY) % OCTAVE) - HALFWAY;
}

export function writtenKeyOf(score: Pick<ScoreModel, 'format' | 'keys'>): WrittenKey | null {
  const first = score.keys[0];
  if (!first && score.format === 'midi') return null;
  const { fifths, minor } = first ?? { fifths: 0, minor: false };
  return { fifths, minor, changes: score.keys.some((key) => key.fifths !== fifths) };
}

function inTheModeOf(written: PieceKey, original: PieceKey | undefined): PieceKey {
  return { fifths: written.fifths, minor: (original ?? written).minor };
}

export function playedKey(
  written: PieceKey,
  transpose: number,
  original: PieceKey | undefined,
): PieceKey {
  const { fifths, minor } = inTheModeOf(written, original);
  return { fifths: transposeFifths(fifths, transpose), minor };
}

export function keyStory(
  written: PieceKey,
  transpose: number,
  original: PieceKey | undefined,
): KeyStory {
  const own = inTheModeOf(written, original);
  const from = original ?? own;
  const nearest = nearestShift(tonicOf(from), tonicOf(own));
  const isHalfwayBack = nearest === -HALFWAY && transpose < 0;
  return {
    played: playedKey(written, transpose, original),
    from,
    keysMoved: (isHalfwayBack ? HALFWAY : nearest) + transpose,
    isOriginalKnown: original !== undefined,
  };
}

export type KeyChoice = 'learning' | 'original';

export function shiftFor(
  choice: KeyChoice,
  written: PieceKey,
  original: PieceKey | undefined,
): number {
  const own = inTheModeOf(written, original);
  if (choice === 'original') return nearestShift(tonicOf(own), tonicOf(original ?? own));
  return nearestShift(tonicOf(own), own.minor ? A : 0);
}

export function sharedKey(
  versions: readonly Pick<MusicRef, 'transpose'>[],
  written: readonly (PieceKey | null | undefined)[],
  original: PieceKey | undefined,
): PieceKey | null {
  const played = versions.map(({ transpose }, i) => {
    const key = written[i];
    return key ? playedKey(key, transpose, original) : null;
  });
  const [first] = played;
  if (!first) return null;
  const isShared = played.every(
    (key) => key !== null && key.fifths === first.fifths && key.minor === first.minor,
  );
  return isShared ? first : null;
}
