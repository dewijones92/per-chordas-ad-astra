import { useSyncExternalStore } from 'react';
import { heldEdits } from '../setlists/held-edits.ts';
import { useUnsettled } from './changed-elsewhere.ts';
import { useDriveFirst } from './use-drive-first.ts';

export function useWhereToSettle(): string | null {
  const unsettled = useUnsettled();
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  const isDriveFirst = useDriveFirst();
  const ready = unsettled.find((entry) => !isDriveFirst(entry));
  if (ready) return `/piece/${ready.pieceId}`;
  return held.some((edit) => !isDriveFirst(edit)) ? '/' : null;
}
