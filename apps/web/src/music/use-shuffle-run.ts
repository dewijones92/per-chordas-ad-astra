import { useState, useSyncExternalStore } from 'react';
import { ShuffleStore, type ShuffleSnapshot } from './shuffle-bag.ts';

export interface ShuffleState {
  store: ShuffleStore;
  snapshot: ShuffleSnapshot;
}

export function useShuffleRun(): ShuffleState {
  const [store] = useState(() => new ShuffleStore());
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return { store, snapshot };
}
