import { parseTags, type Piece, type PiecePatch } from '@pcaa/shared';
import { useDraft } from '../ui/use-draft.ts';
import { tips } from '../strings.ts';

export type Patcher = (p: PiecePatch, keepalive?: boolean) => void;

export function NotesEditor({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [notes, setNotes] = useDraft(piece.notes, (value, keepalive) => {
    if (value !== piece.notes) onPatch({ notes: value }, keepalive);
  });
  return (
    <textarea
      className="input"
      rows={5}
      value={notes}
      placeholder={tips.piece.notesPlaceholder}
      onChange={(e) => {
        setNotes(e.target.value);
      }}
      data-testid="piece-notes"
    />
  );
}

export function TargetTempoField({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [text, setText] = useDraft(String(piece.targetBpm ?? ''), (value, keepalive) => {
    const parsed = value.trim() === '' ? null : Math.round(Number(value));
    const next =
      parsed !== null && Number.isFinite(parsed) && parsed >= 20 && parsed <= 400 ? parsed : null;
    if (next !== piece.targetBpm && (value.trim() === '' || next !== null))
      onPatch({ targetBpm: next }, keepalive);
  });
  return (
    <input
      className="input mini"
      type="number"
      min={20}
      max={400}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
      }}
      data-testid="target-bpm"
    />
  );
}

export function TagsField({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [text, setText] = useDraft(piece.tags.join(', '), (value, keepalive) => {
    const tags = parseTags(value);
    if (tags.join(',') !== piece.tags.join(',')) onPatch({ tags }, keepalive);
  });
  return (
    <input
      className="input"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
      }}
      data-testid="piece-tags"
    />
  );
}
