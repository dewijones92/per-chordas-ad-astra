import { Check, Piece } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { backingTracks, checksAtAGlance, newestFirst } from '../src/piece/version-checks.ts';

const check = (on: string, note: string, result = 'passed') =>
  Check.parse({ on, by: 'A reviewer', kind: 'agent', result, note });
const notes = (checks: readonly { note: string }[]) => checks.map((c) => c.note);

describe('the checks of a version', () => {
  it('are shown newest first, and of one day the one written last comes first', () => {
    const checks = [
      check('2026-12-27', 'first'),
      check('2026-12-28', 'second'),
      check('2026-12-28', 'third'),
      check('2026-12-01', 'late entry'),
    ];
    expect(notes(newestFirst(checks))).toEqual(['third', 'second', 'first', 'late entry']);
    expect(notes(checks)).toEqual(['first', 'second', 'third', 'late entry']);
  });

  it('come down to the last day and everything still open', () => {
    const glance = checksAtAGlance([
      check('2026-12-20', 'a stretch in bar 9', 'open'),
      check('2026-12-28', 'all good'),
    ]);
    expect(glance?.lastOn).toBe('2026-12-28');
    expect(notes(glance?.all ?? [])).toEqual(['all good', 'a stretch in bar 9']);
    expect(notes(glance?.open ?? [])).toEqual(['a stretch in bar 9']);
  });

  it('are nothing at all when there are none', () => {
    expect(checksAtAGlance([])).toBeNull();
  });
});

describe('the backing tracks of a piece', () => {
  const pieceWith = (music: object[]) =>
    Piece.parse({
      id: 'waltz',
      title: 'Waltz',
      tracks: [
        { file: 'easy.mp3', name: 'Easy, played' },
        { file: 'band.mp3', name: 'Band without piano' },
      ],
      music,
      createdAt: '2026-10-07T12:00:00.000Z',
      updatedAt: '2026-10-07T12:00:00.000Z',
    });

  it('leave out a track that is only the recording of a version', () => {
    const piece = pieceWith([
      { file: 'easy.mxl', name: 'Easy', recording: 'easy.mp3' },
      { file: 'full.mxl', name: 'Full', recording: 'gone.mp3' },
      { file: 'plain.mxl', name: 'Plain' },
    ]);
    expect(backingTracks(piece).map((t) => t.file)).toEqual(['band.mp3']);
  });

  it('are all of them when no version names a recording', () => {
    const piece = pieceWith([{ file: 'plain.mxl', name: 'Plain' }]);
    expect(backingTracks(piece).map((t) => t.file)).toEqual(['easy.mp3', 'band.mp3']);
  });
});
