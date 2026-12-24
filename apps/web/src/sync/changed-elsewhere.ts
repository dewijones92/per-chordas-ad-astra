import { PIECE_DRAFTS, Version, type PieceDraftField } from '@pcaa/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { Backend, createKeptList } from './kept-list.ts';

export const CHANGED_ELSEWHERE_KEY = 'pcaa.changed-elsewhere.v1';

const Unsettled = z.object({
  pieceId: z.string(),
  field: z.enum(PIECE_DRAFTS),
  mine: z.string(),
  earlier: z.array(z.string()),
  theirs: z.string(),
  version: Version,
  backend: Backend.optional(),
});
export type Unsettled = z.infer<typeof Unsettled>;

export type Refusal = Omit<Unsettled, 'earlier'>;

export function createChangedElsewhere() {
  const kept = createKeptList(CHANGED_ELSEWHERE_KEY, Unsettled);
  const typed = new Map<string, Map<PieceDraftField, string>>();
  const isFor = (pieceId: string, field: PieceDraftField) => (u: Unsettled) =>
    u.pieceId === pieceId && u.field === field;
  const get = (pieceId: string, field: PieceDraftField): Unsettled | null =>
    kept.getSnapshot().find(isFor(pieceId, field)) ?? null;
  const update = (pieceId: string, field: PieceDraftField, next: Partial<Unsettled>) => {
    const same = isFor(pieceId, field);
    kept.change(kept.getSnapshot().map((u) => (same(u) ? { ...u, ...next } : u)));
  };
  return {
    subscribe: kept.subscribe,
    getSnapshot: kept.getSnapshot,
    get,
    put: (refusal: Refusal): void => {
      const { pieceId, field, theirs } = refusal;
      const before = get(pieceId, field);
      const inBox = before?.mine ?? typed.get(pieceId)?.get(field) ?? refusal.mine;
      const unsaved = new Set([...(before?.earlier ?? []), refusal.mine]);
      const earlier = [...unsaved].filter((text) => text !== inBox && text !== theirs);
      const mine = inBox === theirs ? (earlier.pop() ?? inBox) : inBox;
      console.info('dewidebug changed elsewhere: this tab’s version was not saved', {
        piece: pieceId,
        field,
        mine: mine.length,
        earlier: earlier.length,
        theirs: theirs.length,
        version: refusal.version,
      });
      const same = isFor(pieceId, field);
      const others = kept.getSnapshot().filter((u) => !same(u));
      kept.change([...others, { ...refusal, mine, earlier }]);
    },
    setMine: (pieceId: string, field: PieceDraftField, mine: string): void => {
      const fields = typed.get(pieceId) ?? new Map<PieceDraftField, string>();
      typed.set(pieceId, fields.set(field, mine));
      if (get(pieceId, field) !== null) update(pieceId, field, { mine });
    },
    swapMine: (pieceId: string, field: PieceDraftField, text: string): void => {
      const entry = get(pieceId, field);
      if (!entry?.earlier.includes(text)) return;
      const others = new Set([...entry.earlier, entry.mine]);
      others.delete(text);
      update(pieceId, field, { mine: text, earlier: [...others] });
    },
    drop: (pieceId: string, field: PieceDraftField): void => {
      const same = isFor(pieceId, field);
      kept.change(kept.getSnapshot().filter((u) => !same(u)));
    },
    forgetPiece: (pieceId: string): void => {
      typed.delete(pieceId);
      const gone = kept.getSnapshot().filter((u) => u.pieceId === pieceId);
      if (gone.length === 0) return;
      console.warn('dewidebug changed elsewhere: dropped with its piece', {
        piece: pieceId,
        fields: gone.map((u) => u.field),
      });
      kept.change(kept.getSnapshot().filter((u) => u.pieceId !== pieceId));
    },
  };
}

export const changedElsewhereStore = createChangedElsewhere();

export function useUnsettled(): readonly Unsettled[] {
  return useSyncExternalStore(changedElsewhereStore.subscribe, changedElsewhereStore.getSnapshot);
}
