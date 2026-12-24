import type { PieceDraftField } from '@pcaa/shared';
import { useEffect, useRef } from 'react';
import { strings, tips } from '../strings.ts';
import type { Backend } from '../sync/kept-list.ts';
import { useDriveFirst } from '../sync/use-drive-first.ts';
import { showPanel } from './show-panel.ts';
import './changed-elsewhere.css';

export function ChangedElsewhere({
  field,
  theirs,
  earlier,
  both,
  backend,
  onPutBack,
  onKeepMine,
  onTake,
}: {
  field: PieceDraftField;
  theirs: string;
  earlier: readonly string[];
  both: string | null;
  backend?: Backend | undefined;
  onPutBack: (typed: string) => void;
  onKeepMine: () => void;
  onTake: (next: string) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const isDriveFirst = useDriveFirst()({ backend });
  useEffect(() => {
    if (panel.current) showPanel(panel.current);
  }, []);
  const words = strings.changedElsewhere;
  return (
    <div
      ref={panel}
      className="changed-elsewhere"
      role="alert"
      data-testid="changed-elsewhere"
      data-field={field}
    >
      <p className="changed-elsewhere-what">{words.what[field]}</p>
      <p className="changed-elsewhere-label">{words.theirs}</p>
      <p className="changed-elsewhere-theirs" data-testid="changed-elsewhere-theirs">
        {theirs === '' ? words.nothing : theirs}
      </p>
      {earlier.map((typed) => (
        <div key={typed} className="changed-elsewhere-earlier">
          <p className="changed-elsewhere-label">{words.earlier}</p>
          <p className="changed-elsewhere-theirs" data-testid="changed-elsewhere-earlier">
            {typed === '' ? words.nothing : typed}
          </p>
          <button
            type="button"
            className="btn small ghost"
            title={tips.changedElsewhere.putBack}
            data-testid="changed-elsewhere-put-back"
            onClick={() => {
              onPutBack(typed);
            }}
          >
            {words.putBack}
          </button>
        </div>
      ))}
      {isDriveFirst && (
        <p className="changed-elsewhere-label" data-testid="drive-first">
          {strings.storage.driveFirst}
        </p>
      )}
      <div className="row">
        <button
          type="button"
          className="btn small sun"
          title={tips.changedElsewhere.keepMine}
          data-testid="changed-elsewhere-mine"
          disabled={isDriveFirst}
          onClick={onKeepMine}
        >
          {words.keepMine}
        </button>
        <button
          type="button"
          className="btn small"
          title={tips.changedElsewhere.takeTheirs}
          data-testid="changed-elsewhere-take"
          disabled={isDriveFirst}
          onClick={() => {
            onTake(theirs);
          }}
        >
          {words.takeTheirs}
        </button>
        {both !== null && (
          <button
            type="button"
            className="btn small teal"
            title={tips.changedElsewhere.keepBoth}
            data-testid="changed-elsewhere-both"
            disabled={isDriveFirst}
            onClick={() => {
              onTake(both);
            }}
          >
            {words.keepBoth}
          </button>
        )}
      </div>
    </div>
  );
}
