import type { Setlists } from '@pcaa/shared';
import { createKeptList } from '../sync/kept-list.ts';
import { saveSetlistEdit, SetlistEdit, type SetlistsStore } from './edits.ts';

export const HELD_EDITS_KEY = 'pcaa.held-setlist-edits.v1';

export function createHeldEdits() {
  const held = createKeptList(HELD_EDITS_KEY, SetlistEdit);
  return {
    subscribe: held.subscribe,
    getSnapshot: held.getSnapshot,
    add: (edit: SetlistEdit): void => {
      held.change([...held.getSnapshot(), edit]);
    },
    clear: (): void => {
      held.change([]);
    },
    doAgain: async (store: SetlistsStore, shown: Setlists): Promise<Setlists> => {
      let seen = shown;
      for (const edit of held.getSnapshot()) {
        const outcome = await saveSetlistEdit(store, edit, seen);
        seen = outcome.lists;
        if (outcome.kind === 'held') break;
        held.change(held.getSnapshot().filter((e) => e !== edit));
      }
      return seen;
    },
  };
}

export const heldEdits = createHeldEdits();
