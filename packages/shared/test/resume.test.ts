import { describe, expect, it } from 'vitest';
import { LOOPED_MERGE_CEILING } from '../src/looped.ts';
import {
  emptyResume,
  mergeResume,
  pruneResumeForPiece,
  resumeChangesSince,
  ResumeState,
  todayKeyIsPiece,
} from '../src/resume.ts';

const RIBBON = '4.0-6.0x3';
const MOVED = '5.0-7.0x3';
const span = (passes: number, last: number) => ({
  range: { from: 4, to: 6, bars: 3 },
  passes,
  top: 0.7,
  last,
  day: '2026-12-03',
  dayPasses: passes,
});
const prefs = { speed: 1, loop: null, hidden: [], muted: [], full: false, position: 0 };

const everything = (at: number, piece = 'a'): ResumeState =>
  ResumeState.parse({
    lastPath: { path: `/piece/${piece}`, at },
    scores: { [`${piece}/a.pdf`]: { page: 2, y: 10, at } },
    pieceScore: { [piece]: { file: 'a.pdf', at } },
    loopers: {
      [piece]: { track: 't.wav', positionSec: 3, rate: 1, loop: null, looping: true, at },
    },
    timers: { [piece]: { accumulatedMs: 1000, startedAt: 1, at } },
    opened: { [piece]: { at } },
    zoom: { [`${piece}/a.pdf`]: { value: 1.2, at } },
    viewMode: { mode: 'page', at },
    language: { code: 'zh-Hant-TW', at },
    librarySort: { sort: 'title', reversed: false, at },
    learnKey: { on: true, at },
    scoreFocus: { on: true, at },
    playAlong: { [piece]: { ...prefs, at } },
    pieceView: { [piece]: { mode: 'score', file: null, at } },
    bitsTried: { [`${piece}/a.pdf/b1`]: { at } },
    todayDone: { [`piece/${piece}`]: { at } },
    sessionMinutes: { minutes: 5, at },
    sessionRounds: { on: true, at },
    turnByBars: { [piece]: { on: true, at } },
    nextTime: { [`${piece}/a.pdf/b1`]: { text: 'left hand softer', label: '‘b1’ in a', at } },
    trouble: { [`${piece}/a.mscz`]: { at, bars: { '1': { heat: 0.5, plays: 2 } } } },
    looped: { [`${piece}/a.mscz`]: { [RIBBON]: span(3, at) } },
    loopedGone: { [`${piece}/a.mscz`]: { '9.0-9.0x1': at } },
    forgotten: { 'long-gone': at },
  });

describe('mergeResume', () => {
  const laptop = ResumeState.parse({
    lastPath: { path: '/piece/a', at: 100 },
    scores: { 'a/a.pdf': { page: 2, y: 10, at: 100 }, 'b/b.pdf': { page: 5, y: 0, at: 300 } },
    timers: { a: { accumulatedMs: 60_000, startedAt: 1, at: 100 } },
  });
  const phone = ResumeState.parse({
    lastPath: { path: '/piece/b', at: 200 },
    scores: { 'a/a.pdf': { page: 4, y: 0, at: 250 }, 'b/b.pdf': { page: 1, y: 0, at: 150 } },
  });

  it('keeps the newest entry for every key from either device', () => {
    const merged = mergeResume(laptop, phone);
    expect(merged.lastPath?.path).toBe('/piece/b');
    expect(merged.scores['a/a.pdf']?.page).toBe(4);
    expect(merged.scores['b/b.pdf']?.page).toBe(5);
    expect(merged.timers['a']?.accumulatedMs).toBe(60_000);
  });

  it('is symmetric and has the empty state as identity', () => {
    expect(mergeResume(laptop, phone)).toEqual(mergeResume(phone, laptop));
    expect(mergeResume(laptop, emptyResume())).toEqual(laptop);
    expect(mergeResume(emptyResume(), laptop)).toEqual(laptop);
  });

  it('fills defaults when parsing partial data', () => {
    expect(ResumeState.parse({})).toEqual(emptyResume());
    expect(() => ResumeState.parse({ lastPath: { path: 5, at: 1 } })).toThrow();
  });
});

describe('opened stamps', () => {
  it('merge newest-wins per piece and default to empty for older state', () => {
    const a = ResumeState.parse({ opened: { x: { at: 10 }, y: { at: 50 } } });
    const b = ResumeState.parse({ opened: { x: { at: 30 } } });
    expect(mergeResume(a, b).opened).toEqual({ x: { at: 30 }, y: { at: 50 } });
    expect(ResumeState.parse({ lastPath: null }).opened).toEqual({});
  });
});

describe('view preferences', () => {
  it('merge zoom per score and view mode and library sort newest-wins', () => {
    const a = ResumeState.parse({
      zoom: { 'a/a.pdf': { value: 1.4, at: 10 } },
      viewMode: { mode: 'width', at: 10 },
      librarySort: { sort: 'added', reversed: false, at: 30 },
    });
    const b = ResumeState.parse({
      zoom: { 'a/a.pdf': { value: 0.8, at: 20 }, 'b/b.pdf': { value: 2, at: 5 } },
      viewMode: { mode: 'spread', at: 20 },
    });
    const merged = mergeResume(a, b);
    expect(merged.zoom).toEqual({
      'a/a.pdf': { value: 0.8, at: 20 },
      'b/b.pdf': { value: 2, at: 5 },
    });
    expect(merged.viewMode).toEqual({ mode: 'spread', at: 20 });
    expect(merged.librarySort).toEqual({ sort: 'added', reversed: false, at: 30 });
    expect(mergeResume(b, a)).toEqual(merged);
  });

  it('rejects an unknown view mode or sort', () => {
    expect(() => ResumeState.parse({ viewMode: { mode: 'huge', at: 1 } })).toThrow();
    expect(() =>
      ResumeState.parse({ librarySort: { sort: 'colour', reversed: false, at: 1 } }),
    ).toThrow();
  });
});

describe('the language', () => {
  const mandarin = ResumeState.parse({ language: { code: 'zh-Hant-TW', at: 10 } });
  const english = ResumeState.parse({ language: { code: 'en-GB', at: 20 } });

  it('is not set in a file saved before there was a choice', () => {
    expect(ResumeState.parse({ viewMode: { mode: 'page', at: 1 } }).language).toBeNull();
    expect(emptyResume().language).toBeNull();
  });

  it('merges newest-wins, whichever device asks', () => {
    expect(mergeResume(mandarin, english).language).toEqual({ code: 'en-GB', at: 20 });
    expect(mergeResume(english, mandarin).language).toEqual({ code: 'en-GB', at: 20 });
    expect(mergeResume(mandarin, emptyResume()).language).toEqual({ code: 'zh-Hant-TW', at: 10 });
  });

  it('is sent only when it changed', () => {
    expect(resumeChangesSince(mandarin, english).language).toEqual({ code: 'en-GB', at: 20 });
    expect(resumeChangesSince(mandarin, mandarin).language).toBeNull();
  });

  it('refuses a language the app does not have', () => {
    expect(() => ResumeState.parse({ language: { code: 'xx', at: 1 } })).toThrow();
  });
});

describe('trouble spots', () => {
  const bars = (heat: number, plays: number) => ({ at: 0, bars: { '3': { heat, plays } } });

  it('merge newest-wins per file, whole entry at a time, and default to empty for older state', () => {
    const a = ResumeState.parse({
      trouble: {
        'p/a.mscz': { at: 10, bars: { '1': { heat: 0.3, plays: 1 } } },
        'p/b.mscz': { at: 50, bars: { '2': { heat: 0.6, plays: 4 } } },
      },
    });
    const b = ResumeState.parse({
      trouble: { 'p/a.mscz': { at: 30, bars: { '5': { heat: 0.8, plays: 9 } } } },
    });
    const merged = mergeResume(a, b);
    expect(merged.trouble).toEqual({
      'p/a.mscz': { at: 30, bars: { '5': { heat: 0.8, plays: 9 } } },
      'p/b.mscz': { at: 50, bars: { '2': { heat: 0.6, plays: 4 } } },
    });
    expect(mergeResume(b, a)).toEqual(merged);
    expect(ResumeState.parse({}).trouble).toEqual({});
    expect(emptyResume().trouble).toEqual({});
  });

  it('lets a newer clear win over older heat', () => {
    const heated = ResumeState.parse({
      trouble: { 'p/a.mscz': { at: 10, bars: { '1': { heat: 0.9, plays: 5 } } } },
    });
    const cleared = ResumeState.parse({ trouble: { 'p/a.mscz': { at: 20, bars: {} } } });
    expect(mergeResume(heated, cleared).trouble['p/a.mscz']).toEqual({ at: 20, bars: {} });
  });

  it('rejects a heat outside 0 to 1, a play count that is negative or over 9999, and a bar that is not a number', () => {
    const parse = (entry: unknown) => () => ResumeState.parse({ trouble: { k: entry } });
    expect(parse(bars(1, 9999))).not.toThrow();
    expect(parse(bars(1.1, 1))).toThrow();
    expect(parse(bars(-0.1, 1))).toThrow();
    expect(parse(bars(0.5, -1))).toThrow();
    expect(parse(bars(0.5, 10_000))).toThrow();
    expect(parse(bars(0.5, 1.5))).toThrow();
    expect(parse({ at: 0, bars: { 'bar two': { heat: 0.5, plays: 2 } } })).toThrow();
  });
});

describe('loop ribbons', () => {
  const span = (passes: number, last: number, day: string, dayPasses: number, top = 0.6) => ({
    range: { from: 4, to: 6, bars: 3 },
    passes,
    top,
    last,
    day,
    dayPasses,
  });
  const KEY = '4.0-6.0x3';

  it('keeps both devices spans, and the larger count when they share one', () => {
    const laptop = ResumeState.parse({
      looped: {
        'p/a.mscz': {
          [KEY]: span(12, 1000, '2026-12-01', 4, 0.8),
          '1.0-2.0x2': { ...span(3, 500, '2026-12-01', 3), range: { from: 1, to: 2, bars: 2 } },
        },
      },
    });
    const phone = ResumeState.parse({
      looped: {
        'p/a.mscz': {
          [KEY]: span(9, 2000, '2026-12-02', 2, 0.9),
          '8.0-9.0x2': { ...span(5, 700, '2026-12-02', 5), range: { from: 8, to: 9, bars: 2 } },
        },
      },
    });
    const merged = mergeResume(laptop, phone);
    const file = merged.looped['p/a.mscz'] ?? {};
    expect(Object.keys(file).sort()).toEqual(['1.0-2.0x2', KEY, '8.0-9.0x2']);
    expect(file[KEY]).toEqual(span(12, 2000, '2026-12-02', 2, 0.9));
    expect(mergeResume(phone, laptop)).toEqual(merged);
  });

  it('adds the same day counts as the larger, never the sum, so a resync does not double them', () => {
    const a = ResumeState.parse({ looped: { f: { [KEY]: span(5, 100, '2026-12-03', 5) } } });
    const b = ResumeState.parse({ looped: { f: { [KEY]: span(5, 100, '2026-12-03', 5) } } });
    expect(mergeResume(a, b).looped['f']?.[KEY]).toEqual(span(5, 100, '2026-12-03', 5));
  });

  it('defaults to empty for older state and is kept by the schema', () => {
    expect(ResumeState.parse({}).looped).toEqual({});
    expect(emptyResume().looped).toEqual({});
  });

  it('rejects a key that is not a span key, a count of zero, and a day that is not a date', () => {
    const parse = (spans: unknown) => () => ResumeState.parse({ looped: { f: spans } });
    expect(parse({ [KEY]: span(1, 1, '2026-12-03', 1) })).not.toThrow();
    expect(parse({ 'bars 4-6': span(1, 1, '2026-12-03', 1) })).toThrow();
    expect(parse({ [KEY]: span(0, 1, '2026-12-03', 0) })).toThrow();
    expect(parse({ [KEY]: span(1, 1, 'yesterday', 1) })).toThrow();
  });

  it('keeps the most recently looped spans when a merge would pass the ceiling', () => {
    const many = (from: number, count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => {
          const bar = from + i;
          return [
            `${String(bar)}.0-${String(bar)}.0x1`,
            {
              range: { from: bar, to: bar, bars: 1 },
              passes: 1,
              top: 0.5,
              last: bar,
              day: '2026-12-03',
              dayPasses: 1,
            },
          ];
        }),
      );
    const merged = mergeResume(
      ResumeState.parse({ looped: { f: many(0, 100) } }),
      ResumeState.parse({ looped: { f: many(100, 100) } }),
    );
    const file = merged.looped['f'] ?? {};
    expect(Object.keys(file)).toHaveLength(LOOPED_MERGE_CEILING);
    expect(file['199.0-199.0x1']).toBeDefined();
    expect(file['0.0-0.0x1']).toBeUndefined();
  });

  describe('a ribbon that was moved or dropped on one device', () => {
    const MOVED = '5.0-7.0x3';
    const stored = ResumeState.parse({ looped: { f: { [KEY]: span(8, 1000, '2026-12-03', 8) } } });
    const moved = { ...span(9, 2000, '2026-12-03', 9), range: { from: 5, to: 7, bars: 3 } };
    const afterMove = (at: number) =>
      ResumeState.parse({
        looped: { f: { [MOVED]: moved } },
        loopedGone: { f: { [KEY]: at } },
      });

    it('does not come back from another copy that still holds it, in either merge order', () => {
      const local = afterMove(2000);
      for (const merged of [mergeResume(stored, local), mergeResume(local, stored)]) {
        expect(Object.keys(merged.looped['f'] ?? {})).toEqual([MOVED]);
        expect(merged.loopedGone['f']?.[KEY]).toBe(2000);
      }
    });

    it('does not come back through a second merge of the answer, so the write-back is stable', () => {
      const local = afterMove(2000);
      const answer = mergeResume(stored, local);
      expect(mergeResume(local, answer)).toEqual(answer);
      expect(Object.keys(mergeResume(local, answer).looped['f'] ?? {})).toEqual([MOVED]);
    });

    it('lets a pass looped after the retirement bring the ribbon back, with only the later count', () => {
      const back = ResumeState.parse({ looped: { f: { [KEY]: span(1, 3000, '2026-12-04', 1) } } });
      const merged = mergeResume(mergeResume(stored, afterMove(2000)), back);
      expect(merged.looped['f']?.[KEY]).toEqual(span(1, 3000, '2026-12-04', 1));
    });

    it('keeps the retirement note for the newest 120 spans only, and parses state written before it existed', () => {
      const gone = Object.fromEntries(
        Array.from({ length: 150 }, (_, i) => [`${String(i)}.0-${String(i)}.0x1`, i]),
      );
      const merged = mergeResume(ResumeState.parse({ loopedGone: { f: gone } }), emptyResume());
      expect(Object.keys(merged.loopedGone['f'] ?? {})).toHaveLength(120);
      expect(merged.loopedGone['f']?.['149.0-149.0x1']).toBe(149);
      expect(merged.loopedGone['f']?.['0.0-0.0x1']).toBeUndefined();
      expect(ResumeState.parse({}).loopedGone).toEqual({});
      expect(emptyResume().loopedGone).toEqual({});
    });
  });
});

describe('practise-today stamps', () => {
  it('merge newest-wins per key, default to empty for older state, and are kept by the schema', () => {
    const a = ResumeState.parse({
      bitsTried: { 'p/a.mscz/b1': { at: 10 }, 'p/a.mscz/b2': { at: 50 } },
      todayDone: { 'piece/p': { at: 5 } },
    });
    const b = ResumeState.parse({ bitsTried: { 'p/a.mscz/b1': { at: 30 } } });
    const merged = mergeResume(a, b);
    expect(merged.bitsTried).toEqual({ 'p/a.mscz/b1': { at: 30 }, 'p/a.mscz/b2': { at: 50 } });
    expect(merged.todayDone).toEqual({ 'piece/p': { at: 5 } });
    expect(ResumeState.parse({}).bitsTried).toEqual({});
    expect(ResumeState.parse({}).todayDone).toEqual({});
  });
});

describe('timed session minutes', () => {
  it('default to none, keep the newest choice when merged, and refuse a value out of range', () => {
    expect(ResumeState.parse({}).sessionMinutes).toBeNull();
    expect(emptyResume().sessionMinutes).toBeNull();
    const older = ResumeState.parse({ sessionMinutes: { minutes: 5, at: 10 } });
    const newer = ResumeState.parse({ sessionMinutes: { minutes: 8, at: 20 } });
    expect(mergeResume(older, newer).sessionMinutes).toEqual({ minutes: 8, at: 20 });
    expect(mergeResume(newer, older).sessionMinutes).toEqual({ minutes: 8, at: 20 });
    expect(mergeResume(older, emptyResume()).sessionMinutes).toEqual({ minutes: 5, at: 10 });
    expect(ResumeState.safeParse({ sessionMinutes: { minutes: 0, at: 1 } }).success).toBe(false);
    expect(ResumeState.safeParse({ sessionMinutes: { minutes: 61, at: 1 } }).success).toBe(false);
    expect(ResumeState.safeParse({ sessionMinutes: { minutes: 2.5, at: 1 } }).success).toBe(false);
  });
});

describe('timed session rounds', () => {
  it('default to none, keep the newest choice when merged, and refuse a non-boolean', () => {
    expect(ResumeState.parse({}).sessionRounds).toBeNull();
    expect(emptyResume().sessionRounds).toBeNull();
    const off = ResumeState.parse({ sessionRounds: { on: false, at: 10 } });
    const on = ResumeState.parse({ sessionRounds: { on: true, at: 20 } });
    expect(mergeResume(off, on).sessionRounds).toEqual({ on: true, at: 20 });
    expect(mergeResume(on, off).sessionRounds).toEqual({ on: true, at: 20 });
    expect(mergeResume(off, emptyResume()).sessionRounds).toEqual({ on: false, at: 10 });
    expect(ResumeState.safeParse({ sessionRounds: { on: 'yes', at: 1 } }).success).toBe(false);
  });

  it('are sent by a changes-only push only when they changed', () => {
    const off = ResumeState.parse({ sessionRounds: { on: false, at: 10 } });
    const on = ResumeState.parse({ sessionRounds: { on: true, at: 20 } });
    expect(resumeChangesSince(off, on).sessionRounds).toEqual({ on: true, at: 20 });
    expect(resumeChangesSince(on, on).sessionRounds).toBeNull();
  });
});

describe('next-time notes', () => {
  const note = (text: string, at: number, label = 'Etude') => ({ text, label, at });

  it('default to none, merge newest-wins per item, and a cleared note beats an older one', () => {
    expect(ResumeState.parse({}).nextTime).toEqual({});
    expect(emptyResume().nextTime).toEqual({});
    const a = ResumeState.parse({
      nextTime: { 'piece/p': note('softer', 10), 'p/a.mscz/b1': note('slower', 50) },
    });
    const b = ResumeState.parse({
      nextTime: { 'piece/p': note('', 30), 'p/a.mscz/b2': note('relax', 5) },
    });
    const merged = mergeResume(a, b);
    expect(merged.nextTime).toEqual({
      'piece/p': note('', 30),
      'p/a.mscz/b1': note('slower', 50),
      'p/a.mscz/b2': note('relax', 5),
    });
    expect(mergeResume(b, a)).toEqual(merged);
  });

  it('lose to a later note written after the clearing', () => {
    const cleared = ResumeState.parse({ nextTime: { 'piece/p': note('', 30) } });
    const later = ResumeState.parse({ nextTime: { 'piece/p': note('again', 40) } });
    expect(mergeResume(cleared, later).nextTime['piece/p']?.text).toBe('again');
    expect(mergeResume(later, cleared).nextTime['piece/p']?.text).toBe('again');
  });

  it('hold at most 200 characters, and need the name they were written under', () => {
    const parsed = (text: string) =>
      ResumeState.safeParse({ nextTime: { 'piece/p': note(text, 1) } }).success;
    expect(parsed('x'.repeat(200))).toBe(true);
    expect(parsed('x'.repeat(201))).toBe(false);
    expect(ResumeState.safeParse({ nextTime: { 'piece/p': { text: 'a', at: 1 } } }).success).toBe(
      false,
    );
  });

  it('are sent by a changes-only push for the entries that changed, and for none that did not', () => {
    const before = ResumeState.parse({
      nextTime: { 'piece/p': note('softer', 10), 'p/a.mscz/b1': note('slower', 50) },
    });
    const after = ResumeState.parse({
      nextTime: { 'piece/p': note('', 30), 'p/a.mscz/b1': note('slower', 50) },
    });
    expect(resumeChangesSince(before, after).nextTime).toEqual({ 'piece/p': note('', 30) });
    expect(resumeChangesSince(after, after).nextTime).toEqual({});
  });

  it('are forgotten with their piece, by the same key rule as the done-today marks', () => {
    const state = ResumeState.parse({
      nextTime: {
        'piece/gone': note('a', 1),
        'piece/kept': note('b', 1),
        'gone/a.mscz/b1': note('c', 1),
        'kept/a.mscz/b1': note('d', 1),
        'piece/a.mscz/b1': note('e', 1),
      },
    });
    expect(Object.keys(pruneResumeForPiece(state, 'gone').nextTime).sort()).toEqual([
      'kept/a.mscz/b1',
      'piece/a.mscz/b1',
      'piece/kept',
    ]);
    expect(Object.keys(pruneResumeForPiece(state, 'piece').nextTime).sort()).toEqual([
      'gone/a.mscz/b1',
      'kept/a.mscz/b1',
      'piece/gone',
      'piece/kept',
    ]);
  });
});

describe('todayKeyIsPiece', () => {
  it('says whether a practise-today key is a piece’s own, whole piece or one of its items', () => {
    expect(todayKeyIsPiece('piece/etude', 'etude')).toBe(true);
    expect(todayKeyIsPiece('etude/a.mscz/b1', 'etude')).toBe(true);
    expect(todayKeyIsPiece('etude/a.pdf/bm1', 'etude')).toBe(true);
    expect(todayKeyIsPiece('piece/etude-two', 'etude')).toBe(false);
    expect(todayKeyIsPiece('etude-two/a.mscz/b1', 'etude')).toBe(false);
    expect(todayKeyIsPiece('piece/a.mscz/b1', 'piece')).toBe(true);
    expect(todayKeyIsPiece('piece/etude', 'piece')).toBe(false);
  });
});

describe('pruneResumeForPiece', () => {
  const stamp = { at: 1 };
  const recordFields = (): string[] =>
    Object.entries(emptyResume())
      .filter(
        ([name, value]) => name !== 'forgotten' && value !== null && typeof value === 'object',
      )
      .map(([name]) => name);

  const holding = (keys: string[]): ResumeState => {
    const state: Record<string, unknown> = { ...emptyResume() };
    for (const name of recordFields()) {
      state[name] = Object.fromEntries(keys.map((key) => [key, stamp]));
    }
    return state as ResumeState;
  };

  it('knows every map of the resume state, so a new one cannot be forgotten', () => {
    const pruned = pruneResumeForPiece(
      holding(['gone', 'gone/a.pdf', 'gone/a.mscz/b1', 'kept', 'kept/a.pdf']),
      'gone',
    ) as unknown as Record<string, Record<string, unknown>>;
    for (const name of recordFields()) {
      expect(Object.keys(pruned[name] ?? {}), name).toEqual(['kept', 'kept/a.pdf']);
    }
  });

  it('matches the piece id exactly, never a piece whose id only starts the same', () => {
    const pruned = pruneResumeForPiece(
      holding(['etude', 'etude/a.pdf', 'etude-two', 'etude-two/a.pdf', 'etudes/a.pdf']),
      'etude',
    ) as unknown as Record<string, Record<string, unknown>>;
    for (const name of recordFields()) {
      expect(Object.keys(pruned[name] ?? {}), name).toEqual([
        'etude-two',
        'etude-two/a.pdf',
        'etudes/a.pdf',
      ]);
    }
  });

  it('drops the whole-piece today entry but not that of a piece named after a file', () => {
    const state = ResumeState.parse({
      todayDone: {
        'piece/gone': stamp,
        'piece/kept': stamp,
        'gone/a.mscz/b1': stamp,
        'piece/a.mscz/b1': stamp,
      },
    });
    expect(Object.keys(pruneResumeForPiece(state, 'gone').todayDone).sort()).toEqual([
      'piece/a.mscz/b1',
      'piece/kept',
    ]);
    expect(Object.keys(pruneResumeForPiece(state, 'piece').todayDone).sort()).toEqual([
      'gone/a.mscz/b1',
      'piece/gone',
      'piece/kept',
    ]);
  });

  it('forgets where the app was last open only when that was the piece', () => {
    const at = (path: string) => ({ ...emptyResume(), lastPath: { path, at: 5 } });
    expect(pruneResumeForPiece(at('/piece/gone'), 'gone').lastPath).toBeNull();
    expect(pruneResumeForPiece(at('/piece/gone-too'), 'gone').lastPath?.path).toBe(
      '/piece/gone-too',
    );
    expect(pruneResumeForPiece(at('/log'), 'gone').lastPath?.path).toBe('/log');
  });

  it('keeps the settings that belong to no piece, and does not change the state it is given', () => {
    const state = ResumeState.parse({
      viewMode: { mode: 'page', at: 3 },
      language: { code: 'zh-Hant-TW', at: 3 },
      librarySort: { sort: 'title', reversed: false, at: 4 },
      learnKey: { on: true, at: 5 },
      scoreFocus: { on: true, at: 6 },
      sessionMinutes: { minutes: 8, at: 7 },
      opened: { gone: stamp, kept: stamp },
    });
    const before = JSON.stringify(state);
    const pruned = pruneResumeForPiece(state, 'gone');
    expect(JSON.stringify(state)).toBe(before);
    expect({ ...pruned, opened: state.opened }).toEqual(state);
    expect(Object.keys(pruned.opened)).toEqual(['kept']);
  });

  it('stays dropped when merged with a copy that no longer has the keys, but not with a stale one', () => {
    const stale = ResumeState.parse({ opened: { gone: { at: 9 } } });
    expect(mergeResume(pruneResumeForPiece(stale, 'gone'), emptyResume()).opened).toEqual({});
    expect(mergeResume(pruneResumeForPiece(stale, 'gone'), stale).opened).toHaveProperty('gone');
  });
});

describe('a piece the server was told to forget', () => {
  const forgotten = (at: number) => ResumeState.parse({ forgotten: { gone: at } });
  const both = (a: ResumeState, b: ResumeState) => [mergeResume(a, b), mergeResume(b, a)];

  it('stays forgotten when a device pushes what it still holds from before, whatever kind of place it is', () => {
    const stale = everything(90, 'gone');
    const {
      viewMode,
      language,
      librarySort,
      learnKey,
      scoreFocus,
      sessionMinutes,
      sessionRounds,
    } = stale;
    const settings = {
      viewMode,
      language,
      librarySort,
      learnKey,
      scoreFocus,
      sessionMinutes,
      sessionRounds,
    };
    for (const merged of both(forgotten(100), stale)) {
      expect({ ...merged, forgotten: {} }).toEqual({
        ...emptyResume(),
        ...settings,
        forgotten: {},
      });
    }
  });

  it('is remembered again from what is done after that, so a new piece with its name works', () => {
    const fresh = everything(110, 'gone');
    for (const merged of both(forgotten(100), fresh)) {
      expect(merged.lastPath?.path).toBe('/piece/gone');
      expect(Object.keys(merged.scores)).toEqual(['gone/a.pdf']);
      expect(Object.keys(merged.looped)).toEqual(['gone/a.mscz']);
      expect(Object.keys(merged.nextTime)).toEqual(['gone/a.pdf/b1']);
    }
  });

  it('does not lend the old piece’s loop counts to the same bars looped in the new one', () => {
    const stored = mergeResume(
      forgotten(100),
      ResumeState.parse({ looped: { 'gone/a.mscz': { [RIBBON]: span(2, 110) } } }),
    );
    const stale = ResumeState.parse({ looped: { 'gone/a.mscz': { [RIBBON]: span(50, 90) } } });
    for (const merged of both(stored, stale)) {
      expect(merged.looped['gone/a.mscz']?.[RIBBON]).toEqual(span(2, 110));
    }
  });

  it('takes no other piece with it, not even one whose name starts the same', () => {
    const state = ResumeState.parse({
      opened: { gone: { at: 1 }, 'gone-too': { at: 1 } },
      todayDone: { 'piece/gone': { at: 1 }, 'piece/gone-too': { at: 1 }, 'piece/a/b': { at: 1 } },
      lastPath: { path: '/piece/gone-too', at: 1 },
    });
    for (const merged of both(forgotten(100), state)) {
      expect(Object.keys(merged.opened)).toEqual(['gone-too']);
      expect(Object.keys(merged.todayDone).sort()).toEqual(['piece/a/b', 'piece/gone-too']);
      expect(merged.lastPath?.path).toBe('/piece/gone-too');
    }
  });

  it('keeps the newest of two marks, so an older one cannot let the place back in', () => {
    for (const marks of both(forgotten(50), forgotten(100))) {
      expect(mergeResume(marks, everything(90, 'gone')).opened).toEqual({});
    }
  });
});

describe('resumeChangesSince', () => {
  it('holds nothing when nothing changed, and everything when the other side is empty', () => {
    const filled = everything(100);
    for (const [name, value] of Object.entries(filled)) {
      expect(value === null || Object.keys(value).length === 0, `${name} is filled`).toBe(false);
    }
    expect(resumeChangesSince(filled, filled)).toEqual(emptyResume());
    expect(resumeChangesSince(emptyResume(), filled)).toEqual(filled);
  });

  it('carries only the entries whose value differs, and none that were only dropped', () => {
    const before = ResumeState.parse({
      opened: { a: { at: 1 }, b: { at: 2 }, c: { at: 3 } },
      scores: { 'a/a.pdf': { page: 2, y: 0, at: 5 } },
    });
    const after = ResumeState.parse({
      opened: { a: { at: 1 }, b: { at: 9 }, d: { at: 4 } },
      scores: { 'a/a.pdf': { page: 2, y: 0, at: 5 } },
    });
    const changes = resumeChangesSince(before, after);
    expect(changes.opened).toEqual({ b: { at: 9 }, d: { at: 4 } });
    expect(changes.scores).toEqual({});
  });

  it('carries a single value only when it differs', () => {
    const before = ResumeState.parse({
      lastPath: { path: '/log', at: 1 },
      viewMode: { mode: 'page', at: 1 },
    });
    const after = ResumeState.parse({
      lastPath: { path: '/log', at: 1 },
      viewMode: { mode: 'width', at: 2 },
      librarySort: { sort: 'added', reversed: true, at: 2 },
    });
    const changes = resumeChangesSince(before, after);
    expect(changes.lastPath).toBeNull();
    expect(changes.viewMode).toEqual({ mode: 'width', at: 2 });
    expect(changes.librarySort).toEqual({ sort: 'added', reversed: true, at: 2 });
    expect(changes.learnKey).toBeNull();
  });

  it('carries a looped file or a retirement note only when that file differs', () => {
    const before = ResumeState.parse({
      looped: { f: { [RIBBON]: span(3, 100) }, g: { [RIBBON]: span(2, 50) } },
      loopedGone: { f: { [MOVED]: 5 } },
    });
    const after = ResumeState.parse({
      looped: {
        f: { [RIBBON]: span(3, 100) },
        g: { [RIBBON]: span(4, 200) },
        h: { [RIBBON]: span(1, 10) },
      },
      loopedGone: { f: { [MOVED]: 5 }, g: { [RIBBON]: 7 } },
    });
    const changes = resumeChangesSince(before, after);
    expect(Object.keys(changes.looped).sort()).toEqual(['g', 'h']);
    expect(changes.looped['g']?.[RIBBON]).toEqual(span(4, 200));
    expect(changes.loopedGone).toEqual({ g: { [RIBBON]: 7 } });
  });

  describe('merged into the copy it was taken from, it gives what merging the whole newer copy gives', () => {
    const moved = { ...span(9, 2000), range: { from: 5, to: 7, bars: 3 } };
    const scenarios: [string, ResumeState, ResumeState][] = [
      ['nothing changed', everything(100), everything(100)],
      ['every entry newer', everything(100), everything(200)],
      [
        'one entry newer, one added, one dropped',
        ResumeState.parse({ opened: { a: { at: 1 }, b: { at: 2 } } }),
        ResumeState.parse({ opened: { a: { at: 5 }, c: { at: 3 } } }),
      ],
      [
        'a changed entry that is older than the one held',
        ResumeState.parse({ timers: { p: { accumulatedMs: 9000, startedAt: 1, at: 500 } } }),
        ResumeState.parse({ timers: { p: { accumulatedMs: 1000, startedAt: 1, at: 100 } } }),
      ],
      [
        'a changed entry with the same stamp',
        ResumeState.parse({ zoom: { z: { value: 1, at: 7 } } }),
        ResumeState.parse({ zoom: { z: { value: 2, at: 7 } } }),
      ],
      [
        'single values newer, older and cleared',
        ResumeState.parse({
          lastPath: { path: '/a', at: 5 },
          viewMode: { mode: 'page', at: 5 },
          sessionMinutes: { minutes: 5, at: 5 },
        }),
        ResumeState.parse({
          lastPath: { path: '/b', at: 9 },
          viewMode: { mode: 'width', at: 1 },
          sessionMinutes: null,
        }),
      ],
      [
        'a ribbon moved and its old key retired',
        ResumeState.parse({ looped: { f: { [RIBBON]: span(8, 1000) } } }),
        ResumeState.parse({
          looped: { f: { [MOVED]: moved } },
          loopedGone: { f: { [RIBBON]: 2000 } },
        }),
      ],
      [
        'a ribbon retired with its file otherwise unchanged',
        ResumeState.parse({ looped: { f: { [RIBBON]: span(8, 1000) } } }),
        ResumeState.parse({
          looped: { f: { [RIBBON]: span(8, 1000) } },
          loopedGone: { f: { [RIBBON]: 2000 } },
        }),
      ],
      [
        'a ribbon looped again, a new file and an empty file',
        ResumeState.parse({ looped: { f: { [RIBBON]: span(3, 100) } } }),
        ResumeState.parse({
          looped: {
            f: { [RIBBON]: span(5, 300), [MOVED]: moved },
            g: { [RIBBON]: span(1, 1) },
            e: {},
          },
        }),
      ],
    ];

    it.each(scenarios)('%s', (_name, before, after) => {
      expect(mergeResume(before, resumeChangesSince(before, after))).toEqual(
        mergeResume(before, after),
      );
    });
  });

  it('stays small beside a state of thousands of entries, and does not change what it is given', () => {
    const opened = Object.fromEntries(
      Array.from({ length: 2500 }, (_, i) => [
        `old-piece-${String(i)}`,
        { at: 1_700_000_000_000 + i },
      ]),
    );
    const before = ResumeState.parse({ opened });
    const after = ResumeState.parse({
      opened,
      timers: { p: { accumulatedMs: 7000, startedAt: 3, at: 1_800_000_000_000 } },
      loopers: {
        p: {
          track: 't.wav',
          positionSec: 2,
          rate: 1,
          loop: null,
          looping: true,
          at: 1_800_000_000_000,
        },
      },
    });
    const beforeJson = JSON.stringify(before);
    const afterJson = JSON.stringify(after);
    const changes = resumeChangesSince(before, after);
    expect(JSON.stringify(after).length).toBeGreaterThan(65_536);
    expect(JSON.stringify(changes).length).toBeLessThan(1000);
    expect(changes.timers['p']).toMatchObject({ accumulatedMs: 7000 });
    expect(changes.loopers['p']).toMatchObject({ positionSec: 2 });
    expect(JSON.stringify(before)).toBe(beforeJson);
    expect(JSON.stringify(after)).toBe(afterJson);
  });
});
