import { MAX_BPM, MIN_BPM, parseTags, type Piece, type PiecePatch } from '@pcaa/shared';
import { useState } from 'react';
import { z } from 'zod';
import { changedElsewhereStore, useUnsettled, type Unsettled } from '../sync/changed-elsewhere.ts';
import { DRAFT_PAUSE_MS, useDraft } from '../ui/use-draft.ts';
import { strings, tips } from '../strings.ts';
import { bothNotes } from './both-notes.ts';
import { ChangedElsewhere } from './ChangedElsewhere.tsx';
import { DraftGuard, type DraftRules } from './draft-guard.ts';
import { parseSpotTempo } from './hard-spots.ts';

export type Patcher = (p: PiecePatch, keepalive?: boolean) => Promise<void>;

interface FieldProps {
  piece: Piece;
  onPatch: Patcher;
}

const NOTES: DraftRules<string> = {
  field: 'notes',
  stored: z.string(),
  read: (piece) => piece.notes,
  show: (notes) => notes,
  parse: (text) => text,
  patch: (notes, basedOn) => ({ notes, basedOn: { notes: basedOn } }),
};

const TAGS: DraftRules<string[]> = {
  field: 'tags',
  stored: z.array(z.string()),
  read: (piece) => piece.tags,
  show: (tags) => tags.join(', '),
  parse: parseTags,
  patch: (tags, basedOn) => ({ tags, basedOn: { tags: basedOn } }),
};

const TARGET_TEMPO: DraftRules<number | null> = {
  field: 'targetBpm',
  stored: z.number().nullable(),
  read: (piece) => piece.targetBpm,
  show: (bpm) => String(bpm ?? ''),
  parse: (text) => {
    const parsed = parseSpotTempo(text);
    console.info('dewidebug piece target tempo judged', { value: text, kind: parsed.kind });
    if (parsed.kind === 'invalid') return undefined;
    return parsed.kind === 'tempo' ? parsed.bpm : null;
  },
  patch: (targetBpm, basedOn) => ({ targetBpm, basedOn: { targetBpm: basedOn } }),
};

function useGuardedDraft<T>({ piece, onPatch }: FieldProps, rules: DraftRules<T>) {
  const unsettled =
    useUnsettled().find((u) => u.pieceId === piece.id && u.field === rules.field) ?? null;
  const [guard] = useState(() => new DraftGuard(piece, rules));
  const [invalid, setInvalid] = useState(false);
  const [draft, setDraft, failed] = useDraft(
    guard.startText,
    async (value, keepalive) => {
      const parsed = rules.parse(value);
      setInvalid(parsed === undefined);
      if (parsed !== undefined) await guard.save(parsed, (patch) => onPatch(patch, keepalive));
    },
    DRAFT_PAUSE_MS,
    unsettled !== null,
  );
  const text = unsettled?.mine ?? draft;
  const change = (next: string) => {
    setInvalid(false);
    guard.typed(next);
    setDraft(next);
  };
  const settle = (entry: Unsettled, next: string) => {
    console.info('dewidebug changed elsewhere settled', {
      piece: entry.pieceId,
      field: entry.field,
      keptMine: next === text,
      tookTheirs: next === entry.theirs,
    });
    guard.settle(entry.version);
    change(next);
  };
  return { text, change, failed, invalid, unsettled, settle };
}

function DraftNotSaved({ failed }: { failed: boolean }) {
  if (!failed) return null;
  return (
    <span className="error" role="status" data-testid="draft-not-saved">
      {strings.piece.draftNotSaved}
    </span>
  );
}

function Settle({ draft }: { draft: ReturnType<typeof useGuardedDraft> }) {
  const { unsettled, text, settle } = draft;
  if (!unsettled) return null;
  const earlier = unsettled.earlier.filter((typed) => typed !== text);
  return (
    <ChangedElsewhere
      field={unsettled.field}
      theirs={unsettled.theirs}
      earlier={earlier}
      both={unsettled.field === 'notes' ? bothNotes(unsettled.theirs, ...earlier, text) : null}
      backend={unsettled.backend}
      onPutBack={(typed) => {
        changedElsewhereStore.swapMine(unsettled.pieceId, unsettled.field, typed);
      }}
      onKeepMine={() => {
        settle(unsettled, text);
      }}
      onTake={(next) => {
        settle(unsettled, next);
      }}
    />
  );
}

export function NotesEditor(props: FieldProps) {
  const draft = useGuardedDraft(props, NOTES);
  return (
    <>
      <textarea
        className="input"
        rows={5}
        value={draft.text}
        placeholder={tips.piece.notesPlaceholder}
        onChange={(e) => {
          draft.change(e.target.value);
        }}
        data-testid="piece-notes"
      />
      <DraftNotSaved failed={draft.failed} />
      <Settle draft={draft} />
    </>
  );
}

export function TargetTempoField(props: FieldProps) {
  const draft = useGuardedDraft(props, TARGET_TEMPO);
  return (
    <>
      <label className="row small-field">
        {strings.piece.targetTempo}
        <input
          className="input mini"
          type="number"
          min={MIN_BPM}
          max={MAX_BPM}
          value={draft.text}
          onChange={(e) => {
            draft.change(e.target.value);
          }}
          data-testid="target-bpm"
        />
        {draft.invalid && (
          <span className="error" role="status" data-testid="target-bpm-status">
            {strings.piece.tempoInvalid}
          </span>
        )}
        <DraftNotSaved failed={draft.failed} />
      </label>
      <Settle draft={draft} />
    </>
  );
}

export function TagsField(props: FieldProps) {
  const draft = useGuardedDraft(props, TAGS);
  return (
    <>
      <label className="field">
        {strings.newPiece.tags}
        <input
          className="input"
          value={draft.text}
          onChange={(e) => {
            draft.change(e.target.value);
          }}
          data-testid="piece-tags"
        />
        <DraftNotSaved failed={draft.failed} />
      </label>
      <Settle draft={draft} />
    </>
  );
}
