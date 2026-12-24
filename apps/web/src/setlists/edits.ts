import { Setlist, Setlists, Slug, versionOf, type BasedOn } from '@pcaa/shared';
import { z } from 'zod';
import { ChangedApiError } from '../api/errors.ts';
import { strings } from '../strings.ts';

const MOST_TRIES = 5;

export const SetlistEdit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('add'), list: Setlist }),
  z.object({ kind: z.literal('rename'), list: Setlist, name: z.string() }),
  z.object({ kind: z.literal('delete'), list: Setlist }),
  z.object({
    kind: z.literal('move'),
    list: Setlist,
    piece: z.object({ id: Slug, title: z.string() }),
    delta: z.number(),
  }),
]);
export type SetlistEdit = z.infer<typeof SetlistEdit>;

export interface SetlistsStore {
  putSetlists: (setlists: Setlists, basedOn?: BasedOn) => Promise<Setlists>;
}

export interface EditOutcome {
  kind: 'saved' | 'held';
  lists: Setlists;
}

const listIn = (lists: Setlists, id: string): Setlist | undefined =>
  lists.setlists.find((s) => s.id === id);

function changed(
  { setlists }: Setlists,
  seen: Setlist,
  change: (list: Setlist) => Setlist,
): Setlists {
  return {
    setlists: setlists.some((s) => s.id === seen.id)
      ? setlists.map((s) => (s.id === seen.id ? change(s) : s))
      : [...setlists, change(seen)],
  };
}

function moved(list: Setlist, piece: Slug, delta: number): Setlist {
  const ids = [...list.pieceIds];
  const from = ids.indexOf(piece);
  const to = from + delta;
  const other = ids[to];
  if (from < 0 || other === undefined) return list;
  ids[from] = other;
  ids[to] = piece;
  return { ...list, pieceIds: ids };
}

export function applySetlistEdit(edit: SetlistEdit, lists: Setlists): Setlists {
  switch (edit.kind) {
    case 'add':
      return changed(lists, edit.list, (list) => list);
    case 'rename':
      return changed(lists, edit.list, (list) => ({ ...list, name: edit.name }));
    case 'delete':
      return { setlists: lists.setlists.filter((s) => s.id !== edit.list.id) };
    case 'move':
      return changed(lists, edit.list, (list) => moved(list, edit.piece.id, edit.delta));
  }
}

export function setlistEditText(edit: SetlistEdit): string {
  switch (edit.kind) {
    case 'add':
      return strings.setlistEdits.add(edit.list.name);
    case 'rename':
      return strings.setlistEdits.rename(edit.list.name, edit.name);
    case 'delete':
      return strings.setlistEdits.remove(edit.list.name);
    case 'move':
      return strings.setlistEdits.move(edit.piece.title, edit.list.name);
  }
}

function isAsSeen(edit: SetlistEdit, seen: Setlists, newest: Setlists): boolean {
  if (edit.kind === 'add') return true;
  return versionOf(listIn(seen, edit.list.id)) === versionOf(listIn(newest, edit.list.id));
}

export async function saveSetlistEdit(
  store: SetlistsStore,
  edit: SetlistEdit,
  seen: Setlists,
): Promise<EditOutcome> {
  let newest = seen;
  for (let tries = 0; tries < MOST_TRIES && isAsSeen(edit, seen, newest); tries += 1) {
    try {
      const lists = await store.putSetlists(applySetlistEdit(edit, newest), [versionOf(newest)]);
      return { kind: 'saved', lists };
    } catch (error) {
      if (!(error instanceof ChangedApiError)) throw error;
      newest = Setlists.parse(error.current);
      console.info('dewidebug setlist edit met a newer version; looking again', {
        setlist: edit.list.id,
        setlists: newest.setlists.length,
      });
    }
  }
  console.info('dewidebug setlist edit held back: that setlist was changed elsewhere', {
    setlist: edit.list.id,
  });
  return { kind: 'held', lists: newest };
}

export class SaveOrder {
  private last: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private confirmed: Setlists | null = null;

  confirm(lists: Setlists): void {
    this.confirmed = lists;
  }

  confirmedOnceIdle(): Setlists | null {
    return this.waiting === 0 ? this.confirmed : null;
  }

  run = <T>(job: () => Promise<T>, shown: Setlists | null = null): Promise<T> => {
    if (this.waiting === 0) this.confirmed = shown;
    this.waiting += 1;
    const running = this.last.then(job).finally(() => {
      this.waiting -= 1;
    });
    this.last = running.catch(() => undefined);
    return running;
  };
}
