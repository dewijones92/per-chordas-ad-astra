import { Setlists, versionOf, type BasedOn, type Setlist, type Slug } from '@pcaa/shared';
import { ChangedApiError } from '../api/errors.ts';
import { strings } from '../strings.ts';

const MOST_TRIES = 5;

export interface SetlistEdit {
  what: string;
  listId: string | null;
  apply: (lists: Setlists) => Setlists;
}

export interface SetlistsStore {
  putSetlists: (setlists: Setlists, basedOn?: BasedOn) => Promise<Setlists>;
}

export interface EditOutcome {
  kind: 'saved' | 'held';
  lists: Setlists;
}

const listIn = (lists: Setlists, id: string): Setlist | undefined =>
  lists.setlists.find((s) => s.id === id);

function changing(seen: Setlist, change: (list: Setlist) => Setlist): SetlistEdit['apply'] {
  return ({ setlists }) => ({
    setlists: setlists.some((s) => s.id === seen.id)
      ? setlists.map((s) => (s.id === seen.id ? change(s) : s))
      : [...setlists, change(seen)],
  });
}

export function addSetlist(list: Setlist): SetlistEdit {
  return {
    what: strings.setlistEdits.add(list.name),
    listId: null,
    apply: ({ setlists }) => ({ setlists: [...setlists, list] }),
  };
}

export function renameSetlist(seen: Setlist, name: string): SetlistEdit {
  return {
    what: strings.setlistEdits.rename(seen.name, name),
    listId: seen.id,
    apply: changing(seen, (list) => ({ ...list, name })),
  };
}

export function deleteSetlist(seen: Setlist): SetlistEdit {
  return {
    what: strings.setlistEdits.remove(seen.name),
    listId: seen.id,
    apply: ({ setlists }) => ({ setlists: setlists.filter((s) => s.id !== seen.id) }),
  };
}

export function movePiece(
  seen: Setlist,
  piece: { id: Slug; title: string },
  delta: number,
): SetlistEdit {
  return {
    what: strings.setlistEdits.move(piece.title, seen.name),
    listId: seen.id,
    apply: changing(seen, (list) => {
      const ids = [...list.pieceIds];
      const from = ids.indexOf(piece.id);
      const to = from + delta;
      const other = ids[to];
      if (from < 0 || other === undefined) return list;
      ids[from] = other;
      ids[to] = piece.id;
      return { ...list, pieceIds: ids };
    }),
  };
}

function isAsSeen(edit: SetlistEdit, seen: Setlists, newest: Setlists): boolean {
  if (edit.listId === null) return true;
  return versionOf(listIn(seen, edit.listId)) === versionOf(listIn(newest, edit.listId));
}

export async function saveSetlistEdit(
  store: SetlistsStore,
  edit: SetlistEdit,
  seen: Setlists,
): Promise<EditOutcome> {
  let newest = seen;
  for (let tries = 0; tries < MOST_TRIES && isAsSeen(edit, seen, newest); tries += 1) {
    try {
      const lists = await store.putSetlists(edit.apply(newest), [versionOf(newest)]);
      return { kind: 'saved', lists };
    } catch (error) {
      if (!(error instanceof ChangedApiError)) throw error;
      newest = Setlists.parse(error.current);
      console.info('dewidebug setlist edit met a newer version; looking again', {
        setlist: edit.listId,
        setlists: newest.setlists.length,
      });
    }
  }
  console.info('dewidebug setlist edit held back: that setlist was changed elsewhere', {
    setlist: edit.listId,
  });
  return { kind: 'held', lists: newest };
}

export class SaveOrder {
  private last: Promise<unknown> = Promise.resolve();
  private waiting = 0;

  isIdle(): boolean {
    return this.waiting === 0;
  }

  run = <T>(job: () => Promise<T>): Promise<T> => {
    this.waiting += 1;
    const running = this.last.then(job).finally(() => {
      this.waiting -= 1;
    });
    this.last = running.catch(() => undefined);
    return running;
  };
}
