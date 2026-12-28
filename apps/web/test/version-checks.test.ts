import { Check, Piece } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { checksAtAGlance, newestFirst, recordingTrack } from '../src/piece/version-checks.ts';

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

  it('come down to the last day, the latest note and everything still open', () => {
    const glance = checksAtAGlance([
      check('2026-12-20', 'a stretch in bar 9', 'open'),
      check('2026-12-28', 'all good'),
    ]);
    expect(glance).toMatchObject({ lastOn: '2026-12-28', latest: { note: 'all good' } });
    expect(notes(glance?.open ?? [])).toEqual(['a stretch in bar 9']);
  });

  it('do not show an open note twice when it is the latest', () => {
    const glance = checksAtAGlance([check('2026-12-28', 'too wide', 'open')]);
    expect(glance?.latest).toBeNull();
    expect(notes(glance?.open ?? [])).toEqual(['too wide']);
  });

  it('are nothing at all when there are none', () => {
    expect(checksAtAGlance([])).toBeNull();
  });
});

describe('the recording of a version', () => {
  const piece = Piece.parse({
    id: 'waltz',
    title: 'Waltz',
    tracks: [{ file: 'easy.mp3', name: 'Easy, played' }],
    music: [
      { file: 'easy.mxl', name: 'Easy', recording: 'easy.mp3' },
      { file: 'full.mxl', name: 'Full', recording: 'gone.mp3' },
      { file: 'plain.mxl', name: 'Plain' },
    ],
    createdAt: '2026-10-07T12:00:00.000Z',
    updatedAt: '2026-10-07T12:00:00.000Z',
  });

  it('is the track it names, and nothing when the piece has no such track', () => {
    expect(piece.music.map((m) => recordingTrack(piece, m)?.file ?? null)).toEqual([
      'easy.mp3',
      null,
      null,
    ]);
  });
});
