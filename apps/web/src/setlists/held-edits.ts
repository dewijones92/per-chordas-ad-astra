import { createKeptList } from '../sync/kept-list.ts';
import { SetlistEdit } from './edits.ts';

export const HELD_EDITS_KEY = 'pcaa.held-setlist-edits.v1';

export function createHeldEdits() {
  const held = createKeptList(HELD_EDITS_KEY, SetlistEdit);
  return {
    subscribe: held.subscribe,
    getSnapshot: held.getSnapshot,
    add: (edit: SetlistEdit): void => {
      held.change([...held.getSnapshot(), edit]);
    },
    takeAll: (): readonly SetlistEdit[] => {
      const taken = held.getSnapshot();
      held.change([]);
      return taken;
    },
  };
}

export const heldEdits = createHeldEdits();
