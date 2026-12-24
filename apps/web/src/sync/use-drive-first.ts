import { useSyncExternalStore } from 'react';
import { IS_STATIC_MODE } from '../api/client.ts';
import { staticStorage, type StaticStorageSnapshot } from '../storage/static-backend.ts';
import { useSaves } from './use-sync.ts';

export function isDriveSignedOut(snap: StaticStorageSnapshot, authExpired: boolean): boolean {
  if (snap.authExpired || authExpired) return true;
  return snap.backend === 'local' && snap.rememberedAccount !== null;
}

export function useDriveFirst(): boolean {
  const { authExpired } = useSaves();
  const drive = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);
  return IS_STATIC_MODE && (drive.connecting || isDriveSignedOut(drive, authExpired));
}
