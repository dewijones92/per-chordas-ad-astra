import { useSyncExternalStore } from 'react';
import { IS_STATIC_MODE } from '../api/client.ts';
import { staticStorage, type StaticStorageSnapshot } from '../storage/static-backend.ts';
import type { Backend } from './kept-list.ts';
import { useSaves } from './use-sync.ts';

export function activeBackend(): Backend {
  return staticStorage.getSnapshot().backend;
}

export function isDriveSignedOut(snap: StaticStorageSnapshot, authExpired: boolean): boolean {
  if (snap.authExpired || authExpired) return true;
  return snap.backend === 'local' && snap.rememberedAccount !== null;
}

export function useDriveFirst(): (kept: { backend?: Backend | undefined }) => boolean {
  const { authExpired } = useSaves();
  const drive = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);
  return ({ backend }) => {
    if (!IS_STATIC_MODE) return false;
    if (drive.connecting) return true;
    if (drive.backend === 'local' && backend === 'local') return false;
    return isDriveSignedOut(drive, authExpired);
  };
}
