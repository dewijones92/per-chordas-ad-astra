import type { PieceKey } from '@pcaa/shared';
import { strings, tips } from '../strings.ts';
import { keyStory, type WrittenKey } from './key-story.ts';
import { keyName } from './keys.ts';

const nameOf = (key: PieceKey): string => keyName(key.fifths, key.minor);

function keyText(written: PieceKey, transpose: number, original: PieceKey | undefined): string {
  const { played, from, keysMoved, isOriginalKnown } = keyStory(written, transpose, original);
  if (keysMoved !== 0) return strings.keys.moved(nameOf(played), nameOf(from), keysMoved);
  return isOriginalKnown
    ? strings.keys.original(nameOf(played))
    : strings.keys.written(nameOf(played));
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
      <p className="key-line-key" title={tips.keys.line}>
        {written === undefined && strings.keys.reading}
        {written === null && strings.keys.unknown}
        {written && keyText(written, transpose, original)}
      </p>
      {transpose !== 0 && (
        <p className="small-print" data-testid="key-line-fingers">
          {strings.keys.fingers}
        </p>
      )}
      {written?.changes && (
        <p className="small-print" data-testid="key-line-changes">
          {strings.keys.changes}
        </p>
      )}
    </div>
  );
}
