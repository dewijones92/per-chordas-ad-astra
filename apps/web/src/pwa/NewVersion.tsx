import { useState, useSyncExternalStore } from 'react';
import { strings, tips } from '../strings.ts';
import { newVersionReady, watchNewVersion } from './new-version.ts';
import './pwa.css';

export function NewVersion() {
  const ready = useSyncExternalStore(watchNewVersion, newVersionReady);
  const [later, setLater] = useState(false);
  if (!ready || later) return null;
  return (
    <div className="new-version" role="status" data-testid="new-version">
      <span>{strings.pwa.newVersion}</span>
      <button
        type="button"
        className="btn small sun"
        title={tips.pwa.reload}
        data-testid="new-version-reload"
        onClick={() => {
          window.location.reload();
        }}
      >
        {strings.pwa.reload}
      </button>
      <button
        type="button"
        className="btn small ghost"
        title={tips.pwa.later}
        data-testid="new-version-later"
        onClick={() => {
          setLater(true);
        }}
      >
        {strings.pwa.later}
      </button>
    </div>
  );
}
