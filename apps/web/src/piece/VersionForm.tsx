import { Level, LEVELS, MAX_ABOUT, versionOf, type MusicRef, type Piece } from '@pcaa/shared';
import { useState, type SyntheticEvent } from 'react';
import { api } from '../api/client.ts';
import { ChangedApiError } from '../api/errors.ts';
import { strings, tips } from '../strings.ts';
import { said, type Said } from '../ui/said.ts';
import { ChangedElsewhere } from './ChangedElsewhere.tsx';

const orNull = (text: string): string | null => (text === '' ? null : text);

export function VersionForm({
  pieceId,
  version,
  onClose,
  onSaved,
}: {
  pieceId: string;
  version: MusicRef;
  onClose: () => void;
  onSaved: (next: Piece) => void;
}) {
  const [opened] = useState(version);
  const [about, setAbout] = useState(version.about ?? '');
  const [level, setLevel] = useState<Level | null>(version.level ?? null);
  const [stored, setStored] = useState(version.about ?? '');
  const [theirs, setTheirs] = useState<string | null>(null);
  const [error, setError] = useState<Said | null>(null);
  const [saving, setSaving] = useState(false);

  const showStored = async () => {
    try {
      onSaved(await api.getPiece(pieceId));
    } catch (e) {
      console.warn('dewidebug version description: the stored piece could not be read again', {
        id: pieceId,
        why: String(e),
      });
    }
  };

  const send = async (basedOn: string) => {
    const typed = about.trim();
    const isAboutNew = about !== basedOn && typed !== basedOn;
    const isLevelNew = level !== (opened.level ?? null);
    console.info('dewidebug version description save', {
      id: pieceId,
      file: version.file,
      isAboutNew,
      isLevelNew,
      level,
    });
    if (!isAboutNew && !isLevelNew) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const next = await api.patchPiece(pieceId, {
        describeFile: {
          file: version.file,
          ...(isLevelNew ? { level } : {}),
          ...(isAboutNew ? { about: orNull(typed), basedOn: [versionOf(orNull(basedOn))] } : {}),
        },
      });
      onSaved(next);
      onClose();
    } catch (e) {
      const held = e instanceof ChangedApiError ? e.current['about'] : undefined;
      if (held === null || typeof held === 'string') {
        console.info('dewidebug version description was changed elsewhere; asking which to keep', {
          id: pieceId,
          file: version.file,
        });
        await showStored();
        setTheirs(held ?? '');
        return;
      }
      const why = e instanceof Error ? e.message : String(e);
      console.warn('dewidebug version description save failed', { file: version.file, why });
      setError(said(() => strings.versions.saveFailed(why)));
    } finally {
      setSaving(false);
    }
  };

  const settle = (other: string) => {
    setStored(other);
    setTheirs(null);
  };

  return (
    <form
      className="version-form stack"
      aria-label={tips.versions.form}
      data-testid="version-form"
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        if (theirs === null) void send(stored);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !saving) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <label className="field">
        {strings.versions.aboutLabel}
        <textarea
          className="input"
          rows={3}
          maxLength={MAX_ABOUT}
          value={about}
          placeholder={tips.versions.aboutPlaceholder}
          data-testid="version-about-input"
          onChange={(e) => {
            setAbout(e.target.value);
          }}
        />
      </label>
      {theirs !== null && (
        <ChangedElsewhere
          field="about"
          theirs={theirs}
          earlier={[]}
          both={null}
          onPutBack={setAbout}
          onKeepMine={() => {
            settle(theirs);
            void send(theirs);
          }}
          onTake={(next) => {
            settle(theirs);
            setAbout(next);
          }}
        />
      )}
      <label className="field">
        {strings.versions.levelLabel}
        <select
          className="input"
          value={level ?? ''}
          data-testid="version-level-input"
          onChange={(e) => {
            const chosen = Level.safeParse(e.target.value);
            setLevel(chosen.success ? chosen.data : null);
          }}
        >
          <option value="">{strings.versions.noLevel}</option>
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {strings.versions.levels[l]}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="status" data-testid="version-error">
          {error.text}
        </p>
      )}
      <div className="row">
        <button
          type="submit"
          className="btn small primary"
          disabled={saving || theirs !== null}
          data-testid="version-save"
        >
          {saving ? strings.versions.saving : strings.versions.save}
        </button>
        <button type="button" className="btn small ghost" disabled={saving} onClick={onClose}>
          {strings.versions.cancel}
        </button>
      </div>
    </form>
  );
}
