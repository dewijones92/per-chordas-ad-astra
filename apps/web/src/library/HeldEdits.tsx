import { useState, useSyncExternalStore } from 'react';
import { setlistEditText } from '../setlists/edits.ts';
import { heldEdits } from '../setlists/held-edits.ts';
import { strings, tips } from '../strings.ts';
import { useDriveFirst } from '../sync/use-drive-first.ts';

export function HeldEdits({
  ready,
  onDoAgain,
}: {
  ready: boolean;
  onDoAgain: () => Promise<void>;
}) {
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  const isDriveFirst = useDriveFirst();
  const [sending, setSending] = useState(false);
  if (held.length === 0) return null;
  return (
    <div className="setlists-held" role="alert" data-testid="setlists-held">
      <p>{strings.setlistEdits.held}</p>
      <ul>
        {held.map((edit, i) => (
          <li key={`${String(i)} ${edit.kind}`}>{setlistEditText(edit)}</li>
        ))}
      </ul>
      {isDriveFirst && <p data-testid="drive-first">{strings.storage.driveFirst}</p>}
      <div className="row">
        <button
          type="button"
          className="btn small sun"
          title={tips.setlistEdits.doAgain}
          data-testid="setlists-held-again"
          disabled={!ready || sending || isDriveFirst}
          onClick={() => {
            setSending(true);
            void onDoAgain().then(() => {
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
          onClick={heldEdits.clear}
        >
          {strings.setlistEdits.leave}
        </button>
      </div>
    </div>
  );
}
