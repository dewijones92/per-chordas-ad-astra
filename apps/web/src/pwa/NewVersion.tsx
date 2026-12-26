import { useSyncExternalStore } from 'react';
import { strings, tips } from '../strings.ts';
import { newVersionReady, watchNewVersion } from './new-version.ts';
import './pwa.css';

export function NewVersion() {
  const ready = useSyncExternalStore(watchNewVersion, newVersionReady);
  if (!ready) return null;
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
    </div>
  );
}
