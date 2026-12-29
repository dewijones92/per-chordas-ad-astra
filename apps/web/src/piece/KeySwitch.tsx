import type { Piece, TransposeFile } from '@pcaa/shared';
import { shiftFor, type KeyChoice } from '../music/key-story.ts';
import { useWrittenKeys } from '../music/written-keys.ts';
import { strings, tips } from '../strings.ts';

export function KeySwitch({
  piece,
  onTranspose,
}: {
  piece: Piece;
  onTranspose: (moves: TransposeFile[]) => void;
}) {
  const { originalKey } = piece;
  const written = useWrittenKeys(piece.id, piece.music, true);
  const isReading = written.some((key) => key === undefined);
  const wanted = (choice: KeyChoice): TransposeFile[] =>
    piece.music.flatMap(({ file }, i) => {
      const key = written[i];
      return key ? [{ file, transpose: shiftFor(choice, key, originalKey) }] : [];
    });
  const learning = wanted('learning');
  const original = wanted('original');
  if (!isReading && learning.length === 0) return null;
  const isSame = learning.every(({ transpose }, i) => transpose === original[i]?.transpose);
  const now = new Map(piece.music.map(({ file, transpose }) => [file, transpose]));
  const isNow = (moves: readonly TransposeFile[]): boolean =>
    moves.every(({ file, transpose }) => now.get(file) === transpose);
  if (!isReading && isSame && isNow(learning))
    return (
      <p className="key-switch-same" data-testid="key-switch-same">
        {strings.musicKeys.alreadyEasy}
      </p>
    );
  const choices = [
    {
      choice: 'learning',
      moves: learning,
      label: strings.musicKeys.learning,
      tip: tips.musicKeys.learning,
    },
    {
      choice: 'original',
      moves: original,
      label: originalKey ? strings.musicKeys.originalKey : strings.musicKeys.asWritten,
      tip: originalKey ? tips.musicKeys.originalKey : tips.musicKeys.asWritten,
    },
  ] as const;
  return (
    <div
      className="key-switch"
      role="group"
      aria-label={tips.musicKeys.choose}
      data-testid="key-switch"
    >
      <p>{strings.musicKeys.choose}</p>
      <div className="row key-switch-choices">
        {choices.map(({ choice, moves, label, tip }) => (
          <button
            key={choice}
            type="button"
            className="btn"
            aria-pressed={!isReading && isNow(moves)}
            disabled={isReading}
            title={tip}
            data-key-choice={choice}
            onClick={() => {
              console.info('dewidebug piece key chosen', { id: piece.id, choice, moves });
              if (!isNow(moves)) onTranspose(moves);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
