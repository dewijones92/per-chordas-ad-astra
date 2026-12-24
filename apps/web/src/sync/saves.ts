import { ChangedApiError } from '../api/errors.ts';

type Listener = () => void;

export interface SavesSnapshot {
  inFlight: number;
  lastError: string | null;
  lastSettledAt: number;
  authExpired: boolean;
  placeError: string | null;
}

function createSaves() {
  let snapshot: SavesSnapshot = {
    inFlight: 0,
    lastError: null,
    lastSettledAt: 0,
    authExpired: false,
    placeError: null,
  };
  const listeners = new Set<Listener>();
  const failed = new Map<string, string>();
  const newestFailure = (): string | null => [...failed.values()].at(-1) ?? null;
  const emit = (next: SavesSnapshot) => {
    snapshot = next;
    listeners.forEach((l) => {
      l();
    });
  };
  return {
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: (): SavesSnapshot => snapshot,
    setAuthExpired: (authExpired: boolean): void => {
      if (snapshot.authExpired === authExpired) return;
      emit({ ...snapshot, authExpired });
    },
    setPlaceError: (placeError: string | null): void => {
      if (snapshot.placeError === placeError) return;
      console.info('dewidebug resume place sync state changed', {
        from: snapshot.placeError,
        to: placeError,
      });
      emit({ ...snapshot, placeError });
    },
    fail: (label: string, message: string): void => {
      console.info('dewidebug save failed', { label, message, authExpired: false });
      failed.delete(label);
      failed.set(label, `Could not save ${label}: ${message}`);
      emit({ ...snapshot, lastError: newestFailure(), lastSettledAt: Date.now() });
    },
    track: async <T>(label: string, promise: Promise<T>): Promise<T> => {
      emit({ ...snapshot, inFlight: snapshot.inFlight + 1 });
      try {
        const value = await promise;
        const hadFailed = failed.delete(label);
        if (hadFailed || failed.size > 0) {
          console.info('dewidebug save succeeded', {
            label,
            clearedItsOwnFailure: hadFailed,
            stillFailing: [...failed.keys()],
          });
        }
        emit({
          inFlight: snapshot.inFlight - 1,
          lastError: newestFailure(),
          lastSettledAt: Date.now(),
          authExpired: false,
          placeError: snapshot.placeError,
        });
        return value;
      } catch (error) {
        const authExpired = error instanceof Error && error.name === 'AuthExpiredError';
        const changedElsewhere = error instanceof ChangedApiError;
        const message = error instanceof Error ? error.message : String(error);
        console.info('dewidebug save failed', { label, message, authExpired, changedElsewhere });
        if (changedElsewhere) failed.delete(label);
        else if (!authExpired) {
          failed.delete(label);
          failed.set(label, `Could not save ${label}: ${message}`);
        }
        emit({
          inFlight: snapshot.inFlight - 1,
          lastError: newestFailure(),
          lastSettledAt: Date.now(),
          authExpired: authExpired || snapshot.authExpired,
          placeError: snapshot.placeError,
        });
        throw error;
      }
    },
  };
}

export const saves = createSaves();
