import {
  MAX_ABOUT,
  MAX_BPM,
  MAX_FOLDER_LEVELS,
  MAX_FOLDER_NAME,
  MIN_BPM,
  parseTags,
  readFolderText,
  type Piece,
  type PiecePatch,
} from '@pcaa/shared';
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

const FOLDER: DraftRules<string | null> = {
  field: 'folder',
  stored: z.string().nullable(),
  read: (piece) => piece.folder ?? null,
  show: (folder) => folder ?? '',
  parse: (text) => {
    const reading = readFolderText(text);
    console.info('dewidebug piece folder judged', { value: text, kind: reading.kind });
    if (reading.kind === 'none') return null;
    return reading.kind === 'folder' ? reading.path : undefined;
  },
  patch: (folder, basedOn) => ({ folder, basedOn: { folder: basedOn } }),
};

const ABOUT: DraftRules<string | null> = {
  field: 'about',
  stored: z.string().nullable(),
  read: (piece) => piece.about ?? null,
  show: (about) => about ?? '',
  parse: (text) => (text.trim() === '' ? null : text),
  patch: (about, basedOn) => ({ about, basedOn: { about: basedOn } }),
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

export function AboutField(props: FieldProps) {
  const draft = useGuardedDraft(props, ABOUT);
  return (
    <>
      <label className="field">
        {strings.piece.aboutLabel}
        <textarea
          className="input"
          rows={3}
          maxLength={MAX_ABOUT}
          value={draft.text}
          placeholder={tips.piece.aboutPlaceholder}
          onChange={(e) => {
            draft.change(e.target.value);
          }}
          data-testid="piece-about"
        />
        <DraftNotSaved failed={draft.failed} />
      </label>
      <Settle draft={draft} />
    </>
  );
}

export function FolderField({ folders, ...props }: FieldProps & { folders: readonly string[] }) {
  const draft = useGuardedDraft(props, FOLDER);
  const reading = readFolderText(draft.text);
  const typed = reading.kind === 'folder' ? reading.path : null;
  return (
    <>
      <label className="field">
        {strings.piece.folder}
        <input
          className="input"
          value={draft.text}
          placeholder={tips.piece.folderPlaceholder}
          onChange={(e) => {
            draft.change(e.target.value);
          }}
          data-testid="piece-folder-input"
        />
        {draft.invalid && (
          <span className="error" role="status" data-testid="piece-folder-status">
            {strings.piece.folderInvalid(MAX_FOLDER_LEVELS, MAX_FOLDER_NAME)}
          </span>
        )}
        <DraftNotSaved failed={draft.failed} />
      </label>
      {(folders.length > 0 || draft.text !== '') && (
        <div className="row folder-picks" role="group" aria-label={tips.piece.folderPicks}>
          {folders.map((folder) => (
            <button
              key={folder}
              type="button"
              className="chip"
              aria-pressed={folder === typed}
              data-testid="folder-pick"
              onClick={() => {
                draft.change(folder);
              }}
            >
              {strings.library.folder(folder)}
            </button>
          ))}
          {draft.text !== '' && (
            <button
              type="button"
              className="chip"
              data-testid="folder-clear"
              onClick={() => {
                draft.change('');
              }}
            >
              {strings.piece.folderClear}
            </button>
          )}
        </div>
      )}
      <Settle draft={draft} />
    </>
  );
}
