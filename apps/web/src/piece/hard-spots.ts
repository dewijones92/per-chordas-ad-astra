import { Bpm, type Bookmark, type Piece } from '@pcaa/shared';

export type HardSpot = Bookmark & { targetBpm: number };

export type SpotTempo = { kind: 'empty' } | { kind: 'tempo'; bpm: number } | { kind: 'invalid' };

export const isHardSpot = (mark: Bookmark): mark is HardSpot => mark.targetBpm !== undefined;

export const holdsSpotData = (mark: Bookmark): boolean =>
  mark.targetBpm !== undefined || mark.bestBpm !== undefined;

export const spotsOnScore = (bookmarks: readonly Bookmark[], file: string): number =>
  bookmarks.filter((mark) => mark.score === file && holdsSpotData(mark)).length;

export function parseSpotTempo(text: string): SpotTempo {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  const bpm = Bpm.safeParse(Math.round(Number(trimmed)));
  return bpm.success ? { kind: 'tempo', bpm: bpm.data } : { kind: 'invalid' };
}

export function spotLinkOf(search: string): { spot: string; file: string } | null {
  const params = new URLSearchParams(search);
  const spot = params.get('spot');
  const file = params.get('file');
  return spot && file ? { spot, file } : null;
}

export function linkedSpotOf(piece: Piece, link: { spot: string; file: string } | null) {
  if (!link) return null;
  return piece.bookmarks.find((b) => b.id === link.spot && b.score === link.file) ?? null;
}
