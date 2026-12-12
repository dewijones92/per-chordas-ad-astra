import {
  bitKey,
  pieceKey,
  type TodayBit,
  type TodayFacts,
  type TodayPiece,
  type TodaySpot,
} from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import {
  describeSuggestion,
  rankToday,
  suggestionHref,
  TODAY_LIMIT,
} from '../src/library/today.ts';

const DAY = 24 * 3600 * 1000;
const NOW = new Date(2026, 10, 4, 12, 0).getTime();
const daysAgo = (n: number) => NOW - n * DAY;

const bit = (id: string, bestSpeed: number, over: Partial<TodayBit> = {}): TodayBit =>
  ({ file: 'a.mscz', id, name: id, fromBar: 1, toBar: 4, bestSpeed, ...over }) as TodayBit;

const piece = (id: string, over: Partial<TodayPiece> = {}): TodayPiece =>
  ({
    id,
    title: id,
    pinned: false,
    targetBpm: null,
    lastPractisedAt: null,
    bestBpm: null,
    bits: [],
    spots: [],
    tags: [],
    ...over,
  }) as TodayPiece;

const spot = (id: string, bestBpm: number, targetBpm: number, over: Partial<TodaySpot> = {}) =>
  ({ file: 'a.pdf', id, name: id, page: 2, targetBpm, bestBpm, ...over }) as TodaySpot;
const spotKey = (p: string, s: string) => bitKey(p, 'a.pdf', s);

const facts = (...pieces: TodayPiece[]): TodayFacts => ({ pieces });
const stamps = (entries: Record<string, number> = {}) => new Map(Object.entries(entries));
const keyOf = (p: string, b: string) => bitKey(p, 'a.mscz', b);
const ids = (s: ReturnType<typeof rankToday>) => s.map((x) => x.bit?.id ?? x.spot?.id ?? x.pieceId);

describe('rankToday: hard bits', () => {
  it('suggests a bit that is well below full speed, saying so and when it was last tried', () => {
    const f = facts(
      piece('gran-vals', { title: 'Gran Vals', bits: [bit('run', 0.55, { name: 'The run' })] }),
    );
    const out = rankToday(f, stamps({ [keyOf('gran-vals', 'run')]: daysAgo(6) }), stamps(), NOW);
    expect(out).toHaveLength(1);
    expect(describeSuggestion(out[0]!, NOW)).toBe(
      '📌 ‘The run’ in Gran Vals: best 55%, last tried 6 days ago',
    );
  });

  it('ranks the slower bit above the staler one, and a stale mastered bit still comes back', () => {
    const f = facts(
      piece('p', { bits: [bit('slow', 0.3), bit('stale', 0.95), bit('fresh', 1)] }),
      piece('q', { bits: [bit('old-master', 1)] }),
    );
    const out = rankToday(
      f,
      stamps({
        [keyOf('p', 'slow')]: daysAgo(2),
        [keyOf('p', 'stale')]: daysAgo(20),
        [keyOf('p', 'fresh')]: daysAgo(3),
        [keyOf('q', 'old-master')]: daysAgo(10),
      }),
      stamps(),
      NOW,
    );
    expect(ids(out)).toEqual(['slow', 'stale', 'old-master']);
  });

  it('leaves out a bit tried within the last day, however slow', () => {
    const f = facts(piece('p', { bits: [bit('slow', 0.2)] }));
    const recent = stamps({ [keyOf('p', 'slow')]: NOW - 3 * 3600 * 1000 });
    expect(rankToday(f, recent, stamps(), NOW)).toEqual([]);
  });

  it('with no try on record suggests only a bit that is below speed, never a mastered one', () => {
    const f = facts(
      piece('p', { bits: [bit('mastered', 1), bit('never-got-a-best', 0), bit('slowish', 0.8)] }),
    );
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(ids(out)).toEqual(['never-got-a-best', 'slowish']);
    expect(describeSuggestion(out[0]!, NOW)).toBe('📌 ‘never-got-a-best’ in p: no best speed yet');
  });

  it('says the same bests as the play-along chip: a hand with a best of its own is not "no best speed yet"', () => {
    const withHands = (
      id: string,
      bestSpeed: number,
      bestHand: { right?: number; left?: number },
    ): TodayBit => ({ ...bit(id, bestSpeed), bestHand });
    const f = facts(
      piece('p', { bits: [withHands('right-only', 0, { right: 1 })] }),
      piece('q', { bits: [withHands('left-and-both', 0.6, { left: 0.4 })] }),
      piece('r', { bits: [withHands('all-three', 0.5, { right: 1, left: 0.85 })] }),
    );
    const said = rankToday(
      f,
      stamps({
        [keyOf('p', 'right-only')]: daysAgo(3),
        [keyOf('q', 'left-and-both')]: daysAgo(3),
        [keyOf('r', 'all-three')]: daysAgo(3),
      }),
      stamps(),
      NOW,
    ).map((s) => [s.bit?.id, describeSuggestion(s, NOW)]);
    expect(Object.fromEntries(said as [string, string][])).toEqual({
      'right-only': '📌 ‘right-only’ in p: Right 100%, last tried 3 days ago',
      'left-and-both': '📌 ‘left-and-both’ in q: Left 40% · Both 60%, last tried 3 days ago',
      'all-three': '📌 ‘all-three’ in r: Right 100% · Left 85% · Both 50%, last tried 3 days ago',
    });
  });

  it('treats best above 100% as full speed', () => {
    const f = facts(piece('p', { bits: [bit('fast', 1.2)] }));
    expect(rankToday(f, stamps(), stamps(), NOW)).toEqual([]);
  });

  it('breaks ties by piece title then bit name', () => {
    const f = facts(
      piece('b', {
        title: 'Beta',
        bits: [bit('z', 0.5, { name: 'Zed' }), bit('a', 0.5, { name: 'Alpha' })],
      }),
      piece('a', { title: 'Alpha piece', bits: [bit('x', 0.5)] }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['x', 'a', 'z']);
  });

  it('shows at most two bits of one piece and five suggestions in all', () => {
    const many = (id: string) => piece(id, { bits: [bit('1', 0.1), bit('2', 0.2), bit('3', 0.3)] });
    const out = rankToday(
      facts(many('a'), many('b'), many('c'), many('d')),
      stamps(),
      stamps(),
      NOW,
    );
    expect(out).toHaveLength(TODAY_LIMIT);
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(out.filter((s) => s.pieceId === id).length).toBeLessThanOrEqual(2);
    }
  });
});

describe('rankToday: PDF hard spots', () => {
  it('suggests a spot below its target tempo, saying the best of the target and when it was tried', () => {
    const f = facts(
      piece('etude', { title: 'Etude', spots: [spot('bars', 60, 100, { name: 'Bars 17–32' })] }),
    );
    const out = rankToday(f, stamps({ [spotKey('etude', 'bars')]: daysAgo(3) }), stamps(), NOW);
    expect(out).toHaveLength(1);
    expect(describeSuggestion(out[0]!, NOW)).toBe(
      '📌 ‘Bars 17–32’ in Etude: best 60 of 100 bpm, last tried 3 days ago',
    );
  });

  it('says so when a spot has a target but no best yet', () => {
    const f = facts(piece('etude', { title: 'Etude', spots: [spot('bars', 0, 90)] }));
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(describeSuggestion(out[0]!, NOW)).toBe(
      '📌 ‘bars’ in Etude: no best tempo yet, aiming for 90 bpm',
    );
  });

  it('ranks a spot with the same rules as a bit: slower first, rested and mastered ones left out, stale mastered back', () => {
    const f = facts(
      piece('p', {
        spots: [
          spot('slow', 30, 100),
          spot('fresh', 10, 100),
          spot('mastered', 100, 100),
          spot('stale', 100, 100),
          spot('over', 120, 100),
        ],
      }),
    );
    const tried = stamps({
      [spotKey('p', 'fresh')]: NOW - 3 * 3600 * 1000,
      [spotKey('p', 'stale')]: daysAgo(10),
    });
    expect(ids(rankToday(f, tried, stamps(), NOW))).toEqual(['slow', 'stale']);
  });

  it('mixes spots and bits by score and keeps at most two items for one piece', () => {
    const f = facts(
      piece('p', {
        bits: [bit('b1', 0.5), bit('b2', 0.8)],
        spots: [spot('s1', 20, 100), spot('s2', 70, 100)],
      }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['s1', 'b1']);
  });

  it('does not fall back to the pinned piece while a spot is worth practising, and hides a spot done today', () => {
    const f = facts(
      piece('p', { pinned: true, lastPractisedAt: daysAgo(9), spots: [spot('s', 10, 100)] }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['s']);
    expect(rankToday(f, stamps(), stamps({ [spotKey('p', 's')]: NOW }), NOW)).toEqual([]);
  });

  it('keeps a spot and a bit with the same id apart, because the file is in the key', () => {
    const f = facts(piece('p', { bits: [bit('x', 0.2)], spots: [spot('x', 10, 100)] }));
    const keys = rankToday(f, stamps(), stamps(), NOW).map((s) => s.key);
    expect(new Set(keys).size).toBe(2);
  });

  it('opens the piece on the spot and its PDF', () => {
    const f = facts(
      piece('q', { spots: [spot('b 1', 10, 100, { file: 'a b.pdf' as TodaySpot['file'] })] }),
    );
    expect(suggestionHref(rankToday(f, stamps(), stamps(), NOW)[0]!)).toBe(
      '/piece/q?spot=b+1&file=a+b.pdf',
    );
  });
});

describe('rankToday: pinned pieces', () => {
  it('suggests a pinned piece not practised for a few days, with its best and target tempo', () => {
    const f = facts(
      piece('waltz', {
        title: 'Waltz',
        pinned: true,
        lastPractisedAt: daysAgo(5),
        bestBpm: 90,
        targetBpm: 120,
      }),
    );
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(out).toHaveLength(1);
    expect(out[0]?.bit).toBeNull();
    expect(describeSuggestion(out[0]!, NOW)).toBe(
      '⭐ Waltz: last practised 5 days ago, best 90 of 120 bpm',
    );
  });

  it('skips a pinned piece practised in the last two days, and any piece that is not pinned', () => {
    const f = facts(
      piece('recent', { pinned: true, lastPractisedAt: daysAgo(2) }),
      piece('plain', { pinned: false, lastPractisedAt: daysAgo(30) }),
    );
    expect(rankToday(f, stamps(), stamps(), NOW)).toEqual([]);
  });

  it('suggests a pinned piece never practised', () => {
    const out = rankToday(facts(piece('new', { pinned: true })), stamps(), stamps(), NOW);
    expect(describeSuggestion(out[0]!, NOW)).toBe('⭐ new: not practised yet');
  });

  it('shows only the hard bit when a pinned piece also has one worth practising', () => {
    const f = facts(
      piece('p', { pinned: true, lastPractisedAt: daysAgo(9), bits: [bit('run', 0.4)] }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['run']);
  });

  it('puts a long-neglected pinned piece above a mildly slow bit', () => {
    const f = facts(
      piece('old', { pinned: true, lastPractisedAt: daysAgo(40) }),
      piece('p', { bits: [bit('mild', 0.85)] }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['old', 'mild']);
  });
});

describe('rankToday: done for today and nothing to say', () => {
  const f = facts(piece('p', { pinned: true, bits: [bit('run', 0.4), bit('coda', 0.5)] }));

  it('hides an item marked done today and shows it again tomorrow', () => {
    const doneToday = stamps({ [keyOf('p', 'run')]: new Date(2026, 10, 4, 8, 0).getTime() });
    expect(ids(rankToday(f, stamps(), doneToday, NOW))).toEqual(['coda']);
    const doneYesterday = stamps({ [keyOf('p', 'run')]: new Date(2026, 10, 3, 23, 0).getTime() });
    expect(ids(rankToday(f, stamps(), doneYesterday, NOW))).toEqual(['run', 'coda']);
  });

  it('does not fall back to the piece when every bit is done, and the piece itself can be done', () => {
    const allDone = stamps({ [keyOf('p', 'run')]: NOW, [keyOf('p', 'coda')]: NOW });
    expect(rankToday(f, stamps(), allDone, NOW)).toEqual([]);
    const g = facts(piece('q', { pinned: true }));
    expect(rankToday(g, stamps(), stamps({ [pieceKey('q')]: NOW }), NOW)).toEqual([]);
  });

  it('returns nothing for an empty library', () => {
    expect(rankToday(facts(), stamps(), stamps(), NOW)).toEqual([]);
  });
});

describe('rankToday: warm-up first', () => {
  const warm = (id: string, over: Partial<TodayPiece> = {}) =>
    piece(id, { title: id, tags: ['Warm-up'], ...over });
  const many = (id: string) => piece(id, { bits: [bit('1', 0.1), bit('2', 0.2)] });

  it('puts a piece tagged warm-up before a ranked item that scores far higher', () => {
    const f = facts(many('urgent'), warm('Scales'));
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(ids(out)).toEqual(['Scales', '1', '2']);
    expect(out.map((s) => s.warmUp)).toEqual([true, false, false]);
  });

  it('lists a warm-up piece that is neither pinned nor has a bit, as a whole-piece item', () => {
    const out = rankToday(facts(warm('Scales')), stamps(), stamps(), NOW);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ key: pieceKey('Scales'), pieceId: 'Scales', bit: null });
    expect(suggestionHref(out[0]!)).toBe('/piece/Scales');
  });

  it('accepts the warmup spelling and any case, and ignores a lookalike tag', () => {
    const f = facts(
      piece('a', { tags: ['WARMUP'], title: 'Alpha' }),
      piece('b', { tags: ['warm-ups'], title: 'Beta' }),
      piece('c', { tags: ['wArM-uP'], title: 'Gamma' }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['a', 'c']);
  });

  it('does not count warm-ups against the limit', () => {
    const f = facts(
      warm('w1'),
      warm('w2'),
      warm('w3'),
      many('a'),
      many('b'),
      many('c'),
      many('d'),
    );
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(out.filter((s) => s.warmUp)).toHaveLength(3);
    expect(out.filter((s) => !s.warmUp)).toHaveLength(TODAY_LIMIT);
    expect(out).toHaveLength(3 + TODAY_LIMIT);
    expect(out.slice(0, 3).every((s) => s.warmUp)).toBe(true);
  });

  it('orders warm-ups by their own title, whatever their order in the facts', () => {
    const f = facts(
      warm('z', { title: 'Zigzag' }),
      warm('a', { title: 'Arpeggios' }),
      warm('m', { title: 'Major scales' }),
    );
    expect(ids(rankToday(f, stamps(), stamps(), NOW))).toEqual(['a', 'm', 'z']);
  });

  it('hides a warm-up marked done today and shows it again tomorrow', () => {
    const f = facts(warm('Scales'), warm('Chords'));
    const doneToday = stamps({ [pieceKey('Scales')]: new Date(2026, 10, 4, 8, 0).getTime() });
    expect(ids(rankToday(f, stamps(), doneToday, NOW))).toEqual(['Chords']);
    const yesterday = stamps({ [pieceKey('Scales')]: new Date(2026, 10, 3, 23, 0).getTime() });
    expect(ids(rankToday(f, stamps(), yesterday, NOW))).toEqual(['Chords', 'Scales']);
  });

  it('lists a pinned warm-up once, as a warm-up, and not again as a pinned piece', () => {
    const f = facts(warm('Scales', { pinned: true, lastPractisedAt: daysAgo(9) }));
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(out).toHaveLength(1);
    expect(out[0]?.warmUp).toBe(true);
  });

  it('still ranks the warm-up piece’s own hard bit with the rest', () => {
    const f = facts(warm('Scales', { bits: [bit('run', 0.3)] }));
    const out = rankToday(f, stamps(), stamps(), NOW);
    expect(ids(out)).toEqual(['Scales', 'run']);
    expect(out.map((s) => s.warmUp)).toEqual([true, false]);
  });

  it('says what the warm-up is and when it was last practised', () => {
    const never = rankToday(facts(warm('Scales')), stamps(), stamps(), NOW)[0]!;
    expect(describeSuggestion(never, NOW)).toBe('🎼 Scales: not practised yet');
    const lately = rankToday(
      facts(warm('Scales', { lastPractisedAt: daysAgo(2) })),
      stamps(),
      stamps(),
      NOW,
    )[0]!;
    expect(describeSuggestion(lately, NOW)).toBe('🎼 Scales: last practised 2 days ago');
  });

  it('leaves an ordinary ranking exactly as it was when nothing is tagged', () => {
    const f = facts(many('a'), many('b'));
    expect(rankToday(f, stamps(), stamps(), NOW).every((s) => !s.warmUp)).toBe(true);
  });
});

describe('suggestionHref', () => {
  it('opens a piece, or a piece on one hard bit of one file', () => {
    const f = facts(
      piece('p', { pinned: true, bits: [] }),
      piece('q', { bits: [bit('b 1', 0.2, { file: 'a b.mscz' as TodayBit['file'] })] }),
    );
    const out = rankToday(f, stamps(), stamps(), NOW);
    const hrefs = Object.fromEntries(out.map((s) => [s.pieceId, suggestionHref(s)]));
    expect(hrefs['p']).toBe('/piece/p');
    expect(hrefs['q']).toBe('/piece/q?bit=b+1&file=a+b.mscz');
  });
});
