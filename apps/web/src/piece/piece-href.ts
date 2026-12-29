import type { Piece } from '@pcaa/shared';

export const VERSIONS_ROUTE = '/piece/:id/versions';

export const pieceHref = (id: string): string => `/piece/${id}`;

export const versionsHref = (id: string): string => `${pieceHref(id)}/versions`;

export const hasChoice = (piece: Pick<Piece, 'music'>): boolean => piece.music.length > 1;

export const cardHref = (piece: Pick<Piece, 'id' | 'music'>): string =>
  hasChoice(piece) ? versionsHref(piece.id) : pieceHref(piece.id);
