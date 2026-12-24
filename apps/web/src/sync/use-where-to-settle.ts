import { useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import { heldEdits } from '../setlists/held-edits.ts';
import { useUnsettled } from './changed-elsewhere.ts';
import { useDriveFirst } from './use-drive-first.ts';

export function useWhereToSettle(): string | null {
  const [here] = useLocation();
  const unsettled = useUnsettled();
  const held = useSyncExternalStore(heldEdits.subscribe, heldEdits.getSnapshot);
  const isDriveFirst = useDriveFirst();
  const places = unsettled
    .filter((entry) => !isDriveFirst(entry))
    .map((entry) => `/piece/${entry.pieceId}`);
  if (held.some((edit) => !isDriveFirst(edit))) places.push('/');
  return places.includes(here) ? here : (places[0] ?? null);
}
