import { MusicRef, type Piece } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { allTags, filterPieces } from '../src/library/search.ts';

const piece = (
  id: string,
  title: string,
  artist: string,
  tags: string[],
  notes = '',
  more: Partial<Piece> = {},
): Piece =>
  ({
    id,
    title,
    artist,
    tags,
    notes,
    targetBpm: null,
    scores: [],
    tracks: [],
    music: [],
    bookmarks: [],
    createdAt: '',
    updatedAt: '',
    ...more,
  }) as unknown as Piece;

const pieces = [
  piece('blackbird', 'Blackbird', 'The Beatles', ['fingerstyle', 'learning']),
  piece('romanza', 'Spanish Romance', 'Anon.', ['classical', 'fingerstyle']),
  piece('spider', 'Spider exercise', '', ['warm-up'], 'chromatic 1-2-3-4'),
];

describe('library search', () => {
  it('lists every tag once, sorted', () => {
    expect(allTags(pieces)).toEqual(['classical', 'fingerstyle', 'learning', 'warm-up']);
  });

  it('matches prefixes and small typos, title first', () => {
    expect(filterPieces(pieces, { query: 'black', tags: [] }).map((p) => p.id)).toEqual([
      'blackbird',
    ]);
    expect(filterPieces(pieces, { query: 'romanse', tags: [] }).map((p) => p.id)).toEqual([
      'romanza',
    ]);
    expect(filterPieces(pieces, { query: 'beatles', tags: [] }).map((p) => p.id)).toEqual([
      'blackbird',
    ]);
    expect(filterPieces(pieces, { query: 'chromatic', tags: [] }).map((p) => p.id)).toEqual([
      'spider',
    ]);
  });

  it('finds words in the folder, in what a piece is about and in what a version is about', () => {
    const ids = (query: string) =>
      filterPieces(
        [
          ...pieces,
          piece('lagrima', 'Lágrima', 'Francisco Tárrega', [], '', {
            folder: 'Guitar to piano/Evenings',
            about: 'A tear, in two halves.',
            music: MusicRef.array().parse([
              { file: 'easy.mxl', name: 'Easy', about: 'Without any stretches' },
              { file: 'full.mxl', name: 'Full' },
            ]),
          }),
        ],
        { query, tags: [] },
      ).map((p) => p.id);
    expect(ids('evenings')).toEqual(['lagrima']);
    expect(ids('halves')).toEqual(['lagrima']);
    expect(ids('stretches')).toEqual(['lagrima']);
  });

  it('requires every selected tag', () => {
    expect(filterPieces(pieces, { query: '', tags: ['fingerstyle'] })).toHaveLength(2);
    expect(
      filterPieces(pieces, { query: '', tags: ['fingerstyle', 'classical'] }).map((p) => p.id),
    ).toEqual(['romanza']);
  });

  it('restricts to a setlist in the setlist’s order', () => {
    expect(
      filterPieces(pieces, { query: '', tags: [], pieceIds: ['spider', 'blackbird'] }).map(
        (p) => p.id,
      ),
    ).toEqual(['spider', 'blackbird']);
  });
});
