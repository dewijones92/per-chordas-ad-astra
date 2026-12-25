import { NEXT_TIME_MAX } from '@pcaa/shared';
import { useState } from 'react';
import { strings, tips, units } from '../strings.ts';
import { describeNoteStatus, type NoteStatus } from './next-time.ts';
import type { SessionItem } from './timed-session.ts';

export function NoteField({
  draft,
  onChange,
}: {
  draft: string;
  onChange: (text: string) => void;
}) {
  return (
    <label className="timed-note">
      {strings.session.noteLabel}
      <input
        type="text"
        className="timed-note-input"
        data-testid="session-note"
        maxLength={NEXT_TIME_MAX}
        value={draft}
        placeholder={tips.session.notePlaceholder}
        title={tips.session.note}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </label>
  );
}

export function SummaryNote({
  item,
  stored,
  onSave,
}: {
  item: SessionItem;
  stored: string;
  onSave: (item: SessionItem, typed: string) => NoteStatus | null;
}) {
  const [typed, setTyped] = useState(stored);
  const [status, setStatus] = useState<NoteStatus | null>(null);
  return (
    <li className="timed-summary-note" data-testid="session-summary-item">
      <label className="timed-note">
        {strings.session.noteLabel} {units.itemLabel(item.name)}
        <input
          type="text"
          className="timed-note-input"
          data-testid="session-summary-note"
          maxLength={NEXT_TIME_MAX}
          value={typed}
          placeholder={tips.session.notePlaceholder}
          title={tips.session.note}
          onChange={(e) => {
            setTyped(e.target.value);
            setStatus(null);
          }}
        />
      </label>
      <button
        type="button"
        className="btn small"
        data-testid="session-summary-save"
        title={tips.session.noteSave}
        onClick={() => {
          setStatus(onSave(item, typed));
        }}
      >
        {strings.session.noteSave}
      </button>
      {status && (
        <span className="timed-line" data-testid="session-summary-status" role="status">
          {describeNoteStatus(status)}
        </span>
      )}
    </li>
  );
}
