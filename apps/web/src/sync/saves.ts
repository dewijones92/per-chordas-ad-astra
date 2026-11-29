type Listener = () => void;

export interface SavesSnapshot {
  inFlight: number;
  lastError: string | null;
  lastSettledAt: number;
  authExpired: boolean;
}

function createSaves() {
  let snapshot: SavesSnapshot = {
    inFlight: 0,
    lastError: null,
    lastSettledAt: 0,
    authExpired: false,
  };
  const listeners = new Set<Listener>();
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
    track: async <T>(label: string, promise: Promise<T>): Promise<T> => {
      emit({ ...snapshot, inFlight: snapshot.inFlight + 1 });
      try {
        const value = await promise;
        emit({
          inFlight: snapshot.inFlight - 1,
          lastError: null,
          lastSettledAt: Date.now(),
          authExpired: false,
        });
        return value;
      } catch (error) {
        const authExpired = error instanceof Error && error.name === 'AuthExpiredError';
        const message = error instanceof Error ? error.message : String(error);
        console.info('dewidebug save failed', { label, message, authExpired });
        emit({
          inFlight: snapshot.inFlight - 1,
          lastError: authExpired ? null : `Could not save ${label}: ${message}`,
          lastSettledAt: Date.now(),
          authExpired: authExpired || snapshot.authExpired,
        });
        throw error;
      }
    },
  };
}

export const saves = createSaves();
