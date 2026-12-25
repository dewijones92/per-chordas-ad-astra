import type { ReactNode } from 'react';
import type { LoadState } from './use-annotations.ts';
import { strings, units } from '../strings.ts';

export function DrawingStatusSlot({ children }: { children: ReactNode }) {
  return (
    <div className="drawing-status-slot" data-testid="drawing-status-slot">
      <div className="drawing-status-stack">{children}</div>
    </div>
  );
}

export function DrawingStatus({
  load,
  error,
  reload,
}: {
  load: LoadState;
  error: string | null;
  reload: () => void;
}) {
  if (load === 'error')
    return (
      <p className="error loading-strip" data-testid="drawings-error">
        {strings.drawings.loadFailed} {error && units.message(error)}{' '}
        <button type="button" className="btn small" onClick={reload}>
          {strings.common.retry}
        </button>
      </p>
    );
  if (load === 'ready' && error)
    return (
      <p className="error loading-strip" data-testid="drawings-save-error">
        {strings.drawings.notSaved} {units.message(error)}
      </p>
    );
  if (load === 'loading') return <p className="muted loading-strip">{strings.drawings.loading}</p>;
  return null;
}
