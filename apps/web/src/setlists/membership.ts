import type { Setlists, Slug } from '@pcaa/shared';
import { useCallback, useState } from 'react';
import { api } from '../api/client.ts';
import { strings } from '../strings.ts';
import type { AsyncState } from '../ui/use-async.ts';

export type MembershipStatus =
  | { kind: 'idle' }
  | { kind: 'saving'; member: boolean; setlist: string }
  | { kind: 'done'; member: boolean; setlist: string }
  | { kind: 'failed'; member: boolean; setlist: string; why: string };

export const MEMBERSHIP_IDLE: MembershipStatus = { kind: 'idle' };

export function membershipStatusText(status: MembershipStatus): string | null {
  switch (status.kind) {
    case 'idle':
      return null;
    case 'saving':
      return status.member
        ? strings.piece.setlistAdding(status.setlist)
        : strings.piece.setlistRemoving(status.setlist);
    case 'done':
      return status.member
        ? strings.piece.setlistAdded(status.setlist)
        : strings.piece.setlistRemoved(status.setlist);
    case 'failed':
      return status.member
        ? strings.piece.setlistAddFailed(status.setlist, status.why)
        : strings.piece.setlistRemoveFailed(status.setlist, status.why);
  }
}

export function withMembership(
  lists: Setlists,
  setlistId: string,
  pieceId: Slug,
  member: boolean,
  at?: number,
): Setlists {
  return {
    setlists: lists.setlists.map((list) => {
      if (list.id !== setlistId) return list;
      const others = list.pieceIds.filter((p) => p !== pieceId);
      if (!member) return { ...list, pieceIds: others };
      if (list.pieceIds.includes(pieceId)) return list;
      const place = at === undefined ? others.length : Math.min(Math.max(at, 0), others.length);
      return {
        ...list,
        pieceIds: [...others.slice(0, place), pieceId, ...others.slice(place)],
      };
    }),
  };
}

const atOnce = <T>(job: () => Promise<T>): Promise<T> => job();

export function useSetlistMembership(
  setlists: AsyncState<Setlists>,
  inOrder: <T>(job: () => Promise<T>) => Promise<T> = atOnce,
) {
  const [status, setStatus] = useState<MembershipStatus>(MEMBERSHIP_IDLE);
  const { data, setData } = setlists;

  const change = useCallback(
    (setlistId: string, setlistName: string, pieceId: Slug, member: boolean) => {
      const at = data?.setlists.find((s) => s.id === setlistId)?.pieceIds.indexOf(pieceId);
      console.info('dewidebug setlist membership change', {
        setlist: setlistId,
        piece: pieceId,
        member,
        formerPlace: at ?? null,
      });
      setData((current) =>
        current ? withMembership(current, setlistId, pieceId, member) : current,
      );
      setStatus({ kind: 'saving', member, setlist: setlistName });
      const request = inOrder(() =>
        member ? api.addToSetlist(setlistId, pieceId) : api.removeFromSetlist(setlistId, pieceId),
      );
      request.then(
        () => {
          console.info('dewidebug setlist membership saved', {
            setlist: setlistId,
            piece: pieceId,
            member,
          });
          setStatus({ kind: 'done', member, setlist: setlistName });
        },
        (error: unknown) => {
          const why = error instanceof Error ? error.message : String(error);
          console.info('dewidebug setlist membership refused, putting this one change back', {
            setlist: setlistId,
            piece: pieceId,
            member,
            why,
          });
          setData((current) =>
            current
              ? withMembership(
                  current,
                  setlistId,
                  pieceId,
                  !member,
                  at !== undefined && at >= 0 ? at : undefined,
                )
              : current,
          );
          setStatus({ kind: 'failed', member, setlist: setlistName, why });
        },
      );
    },
    [data, setData, inOrder],
  );

  return { status, change };
}
