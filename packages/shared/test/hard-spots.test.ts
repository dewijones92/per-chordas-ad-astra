import { describe, expect, it } from 'vitest';
import {
  Bookmark,
  BookmarkBest,
  BookmarkMark,
  BookmarkTarget,
  Piece,
  PiecePatch,
} from '../src/schemas.ts';
import {
  bookmarkBestFor,
  bookmarksFor,
  keepBookmarkTempos,
  personOf,
  pieceFor,
  withBookmarkBest,
} from '../src/store/person.ts';
import { spotSpeed, TodayPiece } from '../src/today.ts';

const owner = personOf('dewi@example.com', 'dewi');
const wife = personOf('wife@example.com', 'dewi');
const plain = BookmarkMark.parse({
  id: 'm1',
  name: 'Bars 17-32',
  score: 'etude.pdf',
  page: 2,
  y: 100,
});

describe('bookmarks written before hard spots existed', () => {
  it('still parse, with no tempo fields', () => {
    const old = Piece.parse({
      id: 'etude',
      title: 'Etude',
      bookmarks: [plain],
      createdAt: '2026-10-07T12:00:00.000Z',
      updatedAt: '2026-10-07T12:00:00.000Z',
    });
    expect(old.bookmarks).toEqual([plain]);
    expect(old.bookmarks[0]).not.toHaveProperty('targetBpm');
  });

  it('keep a stored tempo, the owner’s best and a second person’s best', () => {
    const stored = Bookmark.parse({ ...plain, targetBpm: 100, bestBpm: 60, best: { wife: 40 } });
    expect(stored).toMatchObject({ targetBpm: 100, bestBpm: 60, best: { wife: 40 } });
  });

  it('refuse a tempo outside 20 to 400 BPM or a fractional one', () => {
    expect(Bookmark.safeParse({ ...plain, targetBpm: 19 }).success).toBe(false);
    expect(Bookmark.safeParse({ ...plain, bestBpm: 401 }).success).toBe(false);
    expect(Bookmark.safeParse({ ...plain, targetBpm: 90.5 }).success).toBe(false);
    expect(BookmarkTarget.safeParse({ targetBpm: null }).success).toBe(true);
    expect(BookmarkTarget.safeParse({ targetBpm: 90, other: 1 }).success).toBe(false);
    expect(BookmarkBest.safeParse({ bpm: 0 }).success).toBe(false);
  });

  it('are sent by a device as plain bookmarks, whatever tempo fields it still holds', () => {
    const patch = PiecePatch.parse({ bookmarks: [{ ...plain, targetBpm: 100, bestBpm: 60 }] });
    expect(patch.bookmarks?.[0]).toEqual(plain);
  });
});

describe('hard spot bests per person', () => {
  const spot = Bookmark.parse({ ...plain, targetBpm: 100 });

  it('files the owner’s best in the plain field and anyone else’s in the map', () => {
    const mine = withBookmarkBest(owner, spot, 70);
    const hers = withBookmarkBest(wife, mine, 45);
    expect(hers).toMatchObject({ bestBpm: 70, best: { wife: 45 } });
    expect(bookmarkBestFor(owner, hers)).toBe(70);
    expect(bookmarkBestFor(wife, hers)).toBe(45);
    expect(bookmarkBestFor(wife, mine)).toBe(0);
  });

  it('shows each person only their own best, as the plain field, and hides the map', () => {
    const both = withBookmarkBest(wife, withBookmarkBest(owner, spot, 70), 45);
    expect(bookmarksFor(owner, [both])[0]).toEqual({ ...spot, bestBpm: 70 });
    expect(bookmarksFor(wife, [both])[0]).toEqual({ ...spot, bestBpm: 45 });
    const fresh = bookmarksFor(wife, [withBookmarkBest(owner, spot, 70)])[0];
    expect(fresh).toEqual(spot);
    expect(fresh).not.toHaveProperty('bestBpm');
  });

  it('filters a whole piece', () => {
    const piece = Piece.parse({
      id: 'etude',
      title: 'Etude',
      bookmarks: [withBookmarkBest(owner, spot, 70)],
      createdAt: '2026-10-07T12:00:00.000Z',
      updatedAt: '2026-10-07T12:00:00.000Z',
    });
    expect(pieceFor(wife, piece).bookmarks[0]).not.toHaveProperty('bestBpm');
    expect(pieceFor(owner, piece).bookmarks[0]?.bestBpm).toBe(70);
  });
});

describe('a whole bookmark list', () => {
  it('is not a piece patch: bookmarks are added and removed one at a time', () => {
    expect(PiecePatch.safeParse({ bookmarks: [plain] }).success).toBe(false);
    expect(PiecePatch.safeParse({ bookmarks: [] }).success).toBe(false);
  });
});

describe('keeping stored tempos when a device sends the whole bookmark list', () => {
  const stored = [
    Bookmark.parse({ ...plain, targetBpm: 100, bestBpm: 60, best: { wife: 40 } }),
    Bookmark.parse({ ...plain, id: 'm2', name: 'Coda' }),
  ];

  it('re-attaches every tempo field by bookmark id, so a rename or reorder loses nothing', () => {
    const sent = [
      { ...plain, id: 'm2', name: 'Coda' },
      { ...plain, name: 'Renamed' },
    ];
    const kept = keepBookmarkTempos(sent, stored);
    expect(kept[0]).toEqual({ ...plain, id: 'm2', name: 'Coda' });
    expect(kept[1]).toEqual({
      ...plain,
      name: 'Renamed',
      targetBpm: 100,
      bestBpm: 60,
      best: { wife: 40 },
    });
  });

  it('gives a new bookmark no tempo, and drops the tempo of one that was removed', () => {
    const kept = keepBookmarkTempos([{ ...plain, id: 'new' }], stored);
    expect(kept).toEqual([{ ...plain, id: 'new' }]);
  });
});

describe('practise-today facts for hard spots', () => {
  it('default to no spots, so an older server’s answer still parses', () => {
    const parsed = TodayPiece.parse({
      id: 'etude',
      title: 'Etude',
      pinned: false,
      targetBpm: null,
      lastPractisedAt: null,
      bestBpm: null,
      bits: [],
    });
    expect(parsed.spots).toEqual([]);
  });

  it('read a spot’s speed as its best over its target', () => {
    expect(spotSpeed({ bestBpm: 60, targetBpm: 120 })).toBe(0.5);
    expect(spotSpeed({ bestBpm: 0, targetBpm: 120 })).toBe(0);
  });
});
