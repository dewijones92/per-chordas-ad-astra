import { PIECE_DRAFTS, Version, type PieceDraftField } from '@pcaa/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

export const CHANGED_ELSEWHERE_KEY = 'pcaa.changed-elsewhere.v1';

const Unsettled = z.object({
  pieceId: z.string(),
  field: z.enum(PIECE_DRAFTS),
  mine: z.string(),
  theirs: z.string(),
  version: Version,
});
export type Unsettled = z.infer<typeof Unsettled>;

type Listener = () => void;

function readKept(): Unsettled[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(CHANGED_ELSEWHERE_KEY) ?? '[]');
    const kept = z.array(Unsettled).safeParse(raw);
    return kept.success ? kept.data : [];
  } catch {
    return [];
  }
}

function keep(list: readonly Unsettled[]): void {
  try {
    if (list.length === 0) sessionStorage.removeItem(CHANGED_ELSEWHERE_KEY);
    else sessionStorage.setItem(CHANGED_ELSEWHERE_KEY, JSON.stringify(list));
  } catch (error) {
    console.warn('dewidebug changed elsewhere: this tab could not keep it across a reload', {
      error: String(error),
    });
  }
}

const askBeforeClosing = (e: BeforeUnloadEvent): void => {
  e.preventDefault();
};

export function createChangedElsewhere() {
  let list: readonly Unsettled[] = readKept();
  const listeners = new Set<Listener>();
  const watchClosing = () => {
    if (list.length > 0) window.addEventListener('beforeunload', askBeforeClosing);
    else window.removeEventListener('beforeunload', askBeforeClosing);
  };
  const change = (next: readonly Unsettled[]) => {
    list = next;
    keep(list);
    watchClosing();
    listeners.forEach((l) => {
      l();
    });
  };
  const isFor = (pieceId: string, field: PieceDraftField) => (u: Unsettled) =>
    u.pieceId === pieceId && u.field === field;
  const get = (pieceId: string, field: PieceDraftField): Unsettled | null =>
    list.find(isFor(pieceId, field)) ?? null;
  watchClosing();
  return {
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: (): readonly Unsettled[] => list,
    get,
    put: (entry: Unsettled): void => {
      console.info('dewidebug changed elsewhere: this tab’s version was not saved', {
        piece: entry.pieceId,
        field: entry.field,
        mine: entry.mine.length,
        theirs: entry.theirs.length,
        version: entry.version,
      });
      const same = isFor(entry.pieceId, entry.field);
      change([...list.filter((u) => !same(u)), entry]);
    },
    setMine: (pieceId: string, field: PieceDraftField, mine: string): void => {
      if (get(pieceId, field) === null) return;
      const same = isFor(pieceId, field);
      change(list.map((u) => (same(u) ? { ...u, mine } : u)));
    },
    drop: (pieceId: string, field: PieceDraftField): void => {
      const same = isFor(pieceId, field);
      change(list.filter((u) => !same(u)));
    },
    forgetPiece: (pieceId: string): void => {
      const gone = list.filter((u) => u.pieceId === pieceId);
      if (gone.length === 0) return;
      console.warn('dewidebug changed elsewhere: dropped, because the piece is gone', {
        piece: pieceId,
        fields: gone.map((u) => u.field),
      });
      change(list.filter((u) => u.pieceId !== pieceId));
    },
  };
}

export const changedElsewhereStore = createChangedElsewhere();

export function useUnsettled(): readonly Unsettled[] {
  return useSyncExternalStore(changedElsewhereStore.subscribe, changedElsewhereStore.getSnapshot);
}
