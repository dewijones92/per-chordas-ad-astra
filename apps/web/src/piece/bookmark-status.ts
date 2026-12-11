import { strings } from '../strings.ts';

export type BookmarkAction = 'add' | 'remove';

export type BookmarkStatus =
  | { kind: 'idle' }
  | { kind: 'saving'; action: BookmarkAction; name: string }
  | { kind: 'done'; action: BookmarkAction; name: string }
  | { kind: 'failed'; action: BookmarkAction; name: string; why: string };

export const BOOKMARK_IDLE: BookmarkStatus = { kind: 'idle' };

export function bookmarkStatusText(status: BookmarkStatus): string | null {
  switch (status.kind) {
    case 'idle':
      return null;
    case 'saving':
      return status.action === 'add'
        ? strings.piece.spotSaving(status.name)
        : strings.piece.bookmarkRemoving(status.name);
    case 'done':
      return status.action === 'add'
        ? strings.piece.spotSaved(status.name)
        : strings.piece.bookmarkRemoved(status.name);
    case 'failed':
      return status.action === 'add'
        ? strings.piece.spotFailed(status.name, status.why)
        : strings.piece.bookmarkRemoveFailed(status.name, status.why);
  }
}
