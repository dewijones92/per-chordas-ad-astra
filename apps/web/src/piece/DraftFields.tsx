import { MAX_BPM, MIN_BPM, parseTags, type Piece, type PiecePatch } from '@pcaa/shared';
import { useState } from 'react';
import { useDraft } from '../ui/use-draft.ts';
import { strings, tips } from '../strings.ts';
import { parseSpotTempo } from './hard-spots.ts';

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
  const [invalid, setInvalid] = useState(false);
  const [text, setText, failed] = useDraft(
    String(piece.targetBpm ?? ''),
    async (value, keepalive) => {
      const parsed = parseSpotTempo(value);
      console.info('dewidebug piece target tempo judged', {
        value,
        kind: parsed.kind,
        current: piece.targetBpm,
      });
      if (parsed.kind === 'invalid') {
        setInvalid(true);
        return;
      }
      setInvalid(false);
      const next = parsed.kind === 'tempo' ? parsed.bpm : null;
      if (next !== piece.targetBpm) await onPatch({ targetBpm: next }, keepalive);
    },
  );
  return (
    <>
      <input
        className="input mini"
        type="number"
        min={MIN_BPM}
        max={MAX_BPM}
        value={text}
        onChange={(e) => {
          setInvalid(false);
          setText(e.target.value);
        }}
        data-testid="target-bpm"
      />
      {invalid && (
        <span className="error" role="status" data-testid="target-bpm-status">
          {strings.piece.tempoInvalid}
        </span>
      )}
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
