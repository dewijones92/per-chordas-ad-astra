import type { Setlists } from '@pcaa/shared';
import { z } from 'zod';
import { ApiError } from '../api/errors.ts';
import { strings } from '../strings.ts';
import { Backend, createKeptList } from '../sync/kept-list.ts';
import { saveSetlistEdit, SetlistEdit, setlistEditText, type SetlistsStore } from './edits.ts';

export const HELD_EDITS_KEY = 'pcaa.held-setlist-edits.v1';

const HeldEdit = SetlistEdit.and(z.object({ backend: Backend.optional() }));
export type HeldEdit = z.infer<typeof HeldEdit>;

export interface DoneAgain {
  lists: Setlists;
  problems: readonly string[];
  stopped: boolean;
}

const CONTENT_REFUSED = [400, 422];

const isContentRefused = (error: unknown): boolean =>
  error instanceof ApiError && CONTENT_REFUSED.includes(error.status);

export function createHeldEdits() {
  const held = createKeptList(HELD_EDITS_KEY, HeldEdit);
  return {
    subscribe: held.subscribe,
    getSnapshot: held.getSnapshot,
    add: (edit: HeldEdit): void => {
      held.change([...held.getSnapshot(), edit]);
    },
    clear: (): void => {
      held.change([]);
    },
    doAgain: async (
      store: SetlistsStore,
      shown: Setlists,
      edits: readonly HeldEdit[] = held.getSnapshot(),
    ): Promise<DoneAgain> => {
      const problems: string[] = [];
      let lists = shown;
      for (const edit of edits) {
        try {
          const outcome = await saveSetlistEdit(store, edit, lists);
          lists = outcome.lists;
          if (outcome.kind === 'held') break;
          held.change(held.getSnapshot().filter((e) => e !== edit));
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error);
          const stopped = !isContentRefused(error);
          console.info('dewidebug held setlist change not saved; it stays on the list', {
            setlist: edit.list.id,
            stopped,
            why,
          });
          problems.push(strings.setlistEdits.notSaved(setlistEditText(edit), why));
          if (stopped) return { lists, problems, stopped };
        }
      }
      return { lists, problems, stopped: false };
    },
  };
}

export const heldEdits = createHeldEdits();
