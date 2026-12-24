import { useSyncExternalStore } from 'react';
import { heldEdits } from '../setlists/held-edits.ts';
import { useUnsettled } from './changed-elsewhere.ts';

export function useWhereToSettle(): string | null {
  const unsettled = useUnsettled()[0];
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  if (unsettled) return `/piece/${unsettled.pieceId}`;
  return held.length > 0 ? '/' : null;
}
