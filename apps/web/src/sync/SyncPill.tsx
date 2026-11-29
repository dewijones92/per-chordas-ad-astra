import { api } from '../api/client.ts';
import { describeSync } from './describe.ts';
import { useSaves, useServerSync } from './use-sync.ts';
import './sync.css';

export function SyncPill({ testId = 'sync-pill' }: { testId?: string } = {}) {
  const local = useSaves();
  const { status, reachable, authExpired } = useServerSync();
  const label = describeSync(local, status, reachable, authExpired);
  const isAuth = label.tone === 'auth';
  const canFlush = !isAuth && status !== null && status.phase !== 'clean' && local.inFlight === 0;
  return (
    <button
      type="button"
      className={`sync-pill tone-${label.tone}`}
      title={label.detail}
      data-testid={testId}
      data-tone={label.tone}
      disabled={!isAuth && !canFlush}
      onClick={() => {
        if (isAuth) {
          console.info('dewidebug auth expired reload');
          window.location.reload();
        } else {
          void api.flush('button');
        }
      }}
    >
      <span className="dot" aria-hidden="true" />
      <span>{label.text}</span>
      <span className="visually-hidden">{label.detail}</span>
    </button>
  );
}
