import type { Piece, PieceKey } from '@pcaa/shared';
import { useState } from 'react';
import { keyName, normaliseFifths } from '../music/keys.ts';
import { strings, tips, units } from '../strings.ts';
import type { Patcher } from './DraftFields.tsx';

const FIFTHS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
const KEYS: readonly PieceKey[] = [false, true].flatMap((minor) =>
  FIFTHS.map((fifths) => ({ fifths, minor })),
);
const NOT_SAID = '';

const valueOf = ({ fifths, minor }: PieceKey): string =>
  `${String(normaliseFifths(fifths))}:${String(minor)}`;

export function OriginalKeyField({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <label className="field" title={tips.musicKeys.original}>
      {strings.musicKeys.originalLabel}
      <select
        className="input"
        value={piece.originalKey ? valueOf(piece.originalKey) : NOT_SAID}
        data-testid="piece-original-key"
        onChange={(e) => {
          const originalKey = KEYS.find((key) => valueOf(key) === e.target.value) ?? null;
          setError(null);
          onPatch({ originalKey }).catch((why: unknown) => {
            setError(why instanceof Error ? why.message : String(why));
          });
        }}
      >
        <option value={NOT_SAID}>{strings.musicKeys.notSaid}</option>
        {KEYS.map((key) => (
          <option key={valueOf(key)} value={valueOf(key)}>
            {strings.musicKeys.name(keyName(key.fifths, key.minor))}
          </option>
        ))}
      </select>
      {error !== null && (
        <span className="error" role="status">
          {units.message(error)}
        </span>
      )}
    </label>
  );
}
