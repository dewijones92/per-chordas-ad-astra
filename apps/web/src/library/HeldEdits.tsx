import { useState, useSyncExternalStore } from 'react';
import { setlistEditText } from '../setlists/edits.ts';
import { heldEdits, type NotSaved } from '../setlists/held-edits.ts';
import { strings, tips } from '../strings.ts';
import { useDriveFirst } from '../sync/use-drive-first.ts';

export function HeldEdits({
  ready,
  onDoAgain,
}: {
  ready: boolean;
  onDoAgain: () => Promise<readonly NotSaved[]>;
}) {
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  const isDriveFirst = useDriveFirst();
  const [sending, setSending] = useState(false);
  const [problems, setProblems] = useState<readonly NotSaved[]>([]);
  if (held.length === 0) return null;
  const waiting = held.filter((edit) => isDriveFirst(edit));
  return (
    <div className="setlists-held" role="alert" data-testid="setlists-held">
      <p>{strings.setlistEdits.held}</p>
      <ul>
        {held.map((edit, i) => (
          <li key={`${String(i)} ${edit.kind}`}>{setlistEditText(edit)}</li>
        ))}
      </ul>
      {problems.map(({ edit, why }, i) => (
        <p key={`${String(i)} ${edit.kind}`} className="error" data-testid="setlists-held-problem">
          {strings.setlistEdits.notSaved(setlistEditText(edit), why)}
        </p>
      ))}
      {waiting.length > 0 && <p data-testid="drive-first">{strings.storage.driveFirst}</p>}
      <div className="row">
        <button
          type="button"
          className="btn small sun"
          title={tips.setlistEdits.doAgain}
          data-testid="setlists-held-again"
          disabled={!ready || sending || waiting.length === held.length}
          onClick={() => {
            setSending(true);
            void onDoAgain().then((left) => {
              setProblems(left);
              setSending(false);
            });
          }}
        >
          {strings.setlistEdits.doAgain}
        </button>
        <button
          type="button"
          className="btn small ghost"
          title={tips.setlistEdits.leave}
          data-testid="setlists-held-leave"
          disabled={sending}
          onClick={() => {
            setProblems([]);
            heldEdits.clear();
          }}
        >
          {strings.setlistEdits.leave}
        </button>
      </div>
    </div>
  );
}
