import type { Check, Piece, TrackRef } from '@pcaa/shared';

export interface ChecksAtAGlance {
  all: Check[];
  lastOn: string;
  open: Check[];
}

export function newestFirst(checks: readonly Check[]): Check[] {
  return [...checks].reverse().sort((a, b) => b.on.localeCompare(a.on));
}

export function checksAtAGlance(checks: readonly Check[]): ChecksAtAGlance | null {
  const all = newestFirst(checks);
  const [newest] = all;
  if (newest === undefined) return null;
  return { all, lastOn: newest.on, open: all.filter((check) => check.result === 'open') };
}

export function backingTracks(piece: Pick<Piece, 'music' | 'tracks'>): TrackRef[] {
  const recordings = new Set(piece.music.map((version) => version.recording));
  return piece.tracks.filter((track) => !recordings.has(track.file));
}
