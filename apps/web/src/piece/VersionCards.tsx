import type { Check, FileName, MusicRef, Piece } from '@pcaa/shared';
import { useState } from 'react';
import { strings, tips, units } from '../strings.ts';
import { checksAtAGlance, recordingTrack } from './version-checks.ts';
import { VersionForm } from './VersionForm.tsx';
import { VersionRecording } from './VersionRecording.tsx';
import './version-cards.css';

function CheckLine({ check }: { check: Check }) {
  return (
    <li className="version-check" data-testid="version-check" data-result={check.result}>
      <p className="version-check-facts">
        <span>{strings.versions.results[check.result]}</span>
        <span>{strings.versions.kinds[check.kind](check.by)}</span>
        <time dateTime={check.on}>{strings.versions.checkedOn(units.source.day(check.on))}</time>
      </p>
      <p>{check.note}</p>
    </li>
  );
}

function VersionChecks({ checks }: { checks: readonly Check[] }) {
  const glance = checksAtAGlance(checks);
  if (glance === null) return null;
  return (
    <div className="version-checks" data-testid="version-checks">
      <p className="version-checks-summary" data-testid="version-checks-summary">
        {strings.versions.checks(glance.all.length, units.source.day(glance.lastOn))}
      </p>
      {glance.latest && (
        <p data-testid="version-latest-note">{strings.versions.latest(glance.latest.note)}</p>
      )}
      {glance.open.map((check, i) => (
        <p key={i} className="version-open-check" data-testid="version-open-check">
          {strings.versions.stillOpen(check.note)}
        </p>
      ))}
      <details className="version-all-checks">
        <summary data-testid="version-all-checks">{strings.versions.allChecks}</summary>
        <ol>
          {glance.all.map((check, i) => (
            <CheckLine key={i} check={check} />
          ))}
        </ol>
      </details>
    </div>
  );
}

function VersionCard({
  piece,
  version,
  isOpen,
  onOpen,
  onSaved,
}: {
  piece: Piece;
  version: MusicRef;
  isOpen: boolean;
  onOpen: () => void;
  onSaved: (next: Piece) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { about, level, checks = [], transpose } = version;
  const recording = recordingTrack(piece, version);
  const isPlain =
    !editing &&
    about === undefined &&
    level === undefined &&
    recording === null &&
    checks.length === 0;
  return (
    <li
      className={`version-card${isPlain ? ' version-plain' : ''}`}
      data-testid="version-card"
      data-file={version.file}
    >
      <div className="row version-head">
        <span aria-hidden="true">🎹</span>
        <button
          type="button"
          className="btn small ghost version-name"
          aria-current={isOpen ? 'true' : undefined}
          title={tips.versions.open}
          onClick={onOpen}
        >
          {version.name}
        </button>
        {transpose !== 0 && (
          <span className="muted">
            {transpose > 0 ? '+' : '−'}
            {Math.abs(transpose)}
          </span>
        )}
        {level && (
          <span className="version-level" data-level={level} data-testid="version-level">
            {strings.versions.levels[level]}
          </span>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="btn small icon ghost"
          aria-label={tips.versions.edit}
          title={tips.versions.edit}
          aria-expanded={editing}
          data-testid="version-edit"
          onClick={() => {
            setEditing((on) => !on);
          }}
        >
          ✏️
        </button>
      </div>
      {editing ? (
        <VersionForm
          pieceId={piece.id}
          version={version}
          onClose={() => {
            setEditing(false);
          }}
          onSaved={onSaved}
        />
      ) : (
        about && (
          <p className="version-about" data-testid="version-about">
            {about}
          </p>
        )
      )}
      {recording && (
        <VersionRecording key={recording.file} pieceId={piece.id} file={recording.file} />
      )}
      <VersionChecks checks={checks} />
    </li>
  );
}

export function VersionCards({
  piece,
  openFile,
  onOpen,
  onSaved,
}: {
  piece: Piece;
  openFile: string | null;
  onOpen: (file: FileName) => void;
  onSaved: (next: Piece) => void;
}) {
  return (
    <ul className="file-list version-list">
      {piece.music.map((version) => (
        <VersionCard
          key={version.file}
          piece={piece}
          version={version}
          isOpen={version.file === openFile}
          onOpen={() => {
            onOpen(version.file);
          }}
          onSaved={onSaved}
        />
      ))}
    </ul>
  );
}
