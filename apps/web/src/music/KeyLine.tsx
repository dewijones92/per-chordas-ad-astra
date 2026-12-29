import type { PieceKey } from '@pcaa/shared';
import { strings, tips } from '../strings.ts';
import { keyStory, type WrittenKey } from './key-story.ts';
import { keyName } from './keys.ts';

const nameOf = (key: PieceKey): string => keyName(key.fifths, key.minor);

function keyText(written: PieceKey, transpose: number, original: PieceKey | undefined): string {
  const { played, from, keysMoved, isOriginalKnown } = keyStory(written, transpose, original);
  if (keysMoved !== 0) return strings.musicKeys.moved(nameOf(played), nameOf(from), keysMoved);
  return isOriginalKnown
    ? strings.musicKeys.original(nameOf(played))
    : strings.musicKeys.written(nameOf(played));
}

export function KeyLine({
  written,
  transpose,
  original,
}: {
  written: WrittenKey | null | undefined;
  transpose: number;
  original: PieceKey | undefined;
}) {
  return (
    <div className="key-line" data-testid="key-line">
      <p className="key-line-key" title={tips.musicKeys.line}>
        {written === undefined && strings.musicKeys.reading}
        {written === null && strings.musicKeys.unknown}
        {written && keyText(written, transpose, original)}
      </p>
      {transpose !== 0 && (
        <p className="small-print key-line-fingers" data-testid="key-line-fingers">
          {strings.musicKeys.fingers}
        </p>
      )}
      {written?.changes && (
        <p className="small-print" data-testid="key-line-changes">
          {strings.musicKeys.changes}
        </p>
      )}
    </div>
  );
}
