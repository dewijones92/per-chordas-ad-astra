import type { PieceKey } from '@pcaa/shared';
import { api } from '../api/client.ts';
import { shiftFor } from './key-story.ts';
import { readScore } from './load.ts';

export function learnKeyShift(key: PieceKey): number {
  return shiftFor('learning', key, undefined);
}

export async function startInLearnKey(
  pieceId: string,
  file: string,
  bytes: Uint8Array,
): Promise<number> {
  let key: PieceKey;
  try {
    const { score } = readScore(bytes);
    key = score.keys[0] ?? { fifths: 0, minor: false };
  } catch (error) {
    console.info('dewidebug learn key skipped: the file could not be read here', {
      file,
      error: String(error),
    });
    return 0;
  }
  const shift = learnKeyShift(key);
  console.info('dewidebug learn key', { pieceId, file, key, shift });
  if (shift === 0) return 0;
  await api.patchPiece(pieceId, { transposeFile: { file, transpose: shift } });
  return shift;
}
