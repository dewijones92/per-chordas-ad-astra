import type { Check, MusicRef, Piece, TrackRef } from '@pcaa/shared';

export interface ChecksAtAGlance {
  all: Check[];
  lastOn: string;
  latest: Check | null;
  open: Check[];
}

export function newestFirst(checks: readonly Check[]): Check[] {
  return [...checks].reverse().sort((a, b) => b.on.localeCompare(a.on));
}

export function checksAtAGlance(checks: readonly Check[]): ChecksAtAGlance | null {
  const all = newestFirst(checks);
  const [newest] = all;
  if (newest === undefined) return null;
  return {
    all,
    lastOn: newest.on,
    latest: newest.result === 'open' ? null : newest,
    open: all.filter((check) => check.result === 'open'),
  };
}

export function recordingTrack(piece: Piece, version: MusicRef): TrackRef | null {
  if (version.recording === undefined) return null;
  return piece.tracks.find((t) => t.file === version.recording) ?? null;
}
