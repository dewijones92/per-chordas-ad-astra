import { strings, tips } from '../strings.ts';
import { askToInstall, useInstallWay } from './install-app.ts';
import './pwa.css';

export function InstallApp({ hint = false }: { hint?: boolean }) {
  const way = useInstallWay();
  if (way === 'installed' || way === 'none') return null;
  return (
    <div className="install-app" data-testid="install-app" data-way={way}>
      {way === 'prompt' ? (
        <button
          type="button"
          className="btn small"
          title={tips.pwa.install}
          data-testid="install-button"
          onClick={askToInstall}
        >
          {strings.pwa.install}
        </button>
      ) : (
        <details className="install-help">
          <summary>{strings.pwa.install}</summary>
          <p>{strings.pwa.installIos}</p>
        </details>
      )}
      {hint && <p className="muted small-print">{strings.pwa.installHint}</p>}
    </div>
  );
}
