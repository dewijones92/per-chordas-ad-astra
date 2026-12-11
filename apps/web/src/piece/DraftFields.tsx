import { parseTags, type Piece, type PiecePatch } from '@pcaa/shared';
import { useDraft } from '../ui/use-draft.ts';
import { strings, tips } from '../strings.ts';

export type Patcher = (p: PiecePatch, keepalive?: boolean) => Promise<void>;

function DraftNotSaved({ failed }: { failed: boolean }) {
  if (!failed) return null;
  return (
    <span className="error" role="status" data-testid="draft-not-saved">
      {strings.piece.draftNotSaved}
    </span>
  );
}

export function NotesEditor({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [notes, setNotes, failed] = useDraft(piece.notes, async (value, keepalive) => {
    if (value !== piece.notes) await onPatch({ notes: value }, keepalive);
  });
  return (
    <>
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
      <DraftNotSaved failed={failed} />
    </>
  );
}

export function TargetTempoField({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [text, setText, failed] = useDraft(
    String(piece.targetBpm ?? ''),
    async (value, keepalive) => {
      const parsed = value.trim() === '' ? null : Math.round(Number(value));
      const next =
        parsed !== null && Number.isFinite(parsed) && parsed >= 20 && parsed <= 400 ? parsed : null;
      if (next !== piece.targetBpm && (value.trim() === '' || next !== null))
        await onPatch({ targetBpm: next }, keepalive);
    },
  );
  return (
    <>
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
      <DraftNotSaved failed={failed} />
    </>
  );
}

export function TagsField({ piece, onPatch }: { piece: Piece; onPatch: Patcher }) {
  const [text, setText, failed] = useDraft(piece.tags.join(', '), async (value, keepalive) => {
    const tags = parseTags(value);
    if (tags.join(',') !== piece.tags.join(',')) await onPatch({ tags }, keepalive);
  });
  return (
    <>
      <input
        className="input"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        data-testid="piece-tags"
      />
      <DraftNotSaved failed={failed} />
    </>
  );
}
