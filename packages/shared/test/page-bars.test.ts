import { describe, expect, it } from 'vitest';
import { PAGE_BARS_MAX, PageBarsPut, Piece } from '../src/schemas.ts';
import {
  emptyResume,
  mergeResume,
  pruneResumeForPiece,
  resumeChangesSince,
  ResumeState,
} from '../src/resume.ts';

const PIECE = {
  id: 'etude',
  title: 'Etude',
  createdAt: '2026-12-12T10:00:00.000Z',
  updatedAt: '2026-12-12T10:00:00.000Z',
};

describe('the bars on a page (PageBarsPut)', () => {
  it('takes a whole number of bars from 1 to the most a page holds, or null to clear it', () => {
    expect(PAGE_BARS_MAX).toBe(64);
    for (const bars of [1, 8, 64]) expect(PageBarsPut.parse({ bars })).toEqual({ bars });
    expect(PageBarsPut.parse({ bars: null })).toEqual({ bars: null });
  });

  it('refuses nothing, zero, a fraction, too many, text, and any other field', () => {
    const refused = [{}, { bars: 0 }, { bars: 1.5 }, { bars: 65 }, { bars: '8' }, { bars: -2 }];
    for (const body of refused) {
      expect(PageBarsPut.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
    expect(PageBarsPut.safeParse({ bars: 8, page: 2 }).success).toBe(false);
  });
});

describe('a piece’s page bars', () => {
  it('is absent on a piece that never had any, so an older piece reads as it did', () => {
    expect(Piece.parse(PIECE).pageBars).toBeUndefined();
    expect('pageBars' in Piece.parse(PIECE)).toBe(false);
  });

  it('is the bars of each page of each score, keyed by file name and page number', () => {
    const piece = Piece.parse({ ...PIECE, pageBars: { 'etude.pdf': { '1': 8, '2': 16 } } });

    expect(piece.pageBars).toEqual({ 'etude.pdf': { '1': 8, '2': 16 } });
  });

  it('refuses a page that is not a number, a page of zero and a count of bars that is not allowed', () => {
    for (const bars of [{ x: 8 }, { '0': 8 }, { '1': 0 }, { '1': 65 }, { '1': 2.5 }]) {
      expect(Piece.safeParse({ ...PIECE, pageBars: { 'etude.pdf': bars } }).success).toBe(false);
    }
  });
});

describe('turn by bars in the resume state', () => {
  const on = (pieceId: string, at: number) => ({ [pieceId]: { on: true, at } });

  it('is empty by default, so it is off for every piece', () => {
    expect(ResumeState.parse({}).turnByBars).toEqual({});
    expect(emptyResume().turnByBars).toEqual({});
  });

  it('keeps the newest choice for each piece from either device', () => {
    const laptop = ResumeState.parse({
      turnByBars: { ...on('etude', 100), waltz: { on: true, at: 300 } },
    });
    const phone = ResumeState.parse({
      turnByBars: { etude: { on: false, at: 200 }, jig: { on: true, at: 50 } },
    });

    const merged = mergeResume(laptop, phone);

    expect(merged.turnByBars).toEqual({
      etude: { on: false, at: 200 },
      waltz: { on: true, at: 300 },
      jig: { on: true, at: 50 },
    });
    expect(mergeResume(phone, laptop)).toEqual(merged);
  });

  it('sends only the pieces whose choice changed', () => {
    const before = ResumeState.parse({ turnByBars: on('etude', 100) });
    const after = ResumeState.parse({
      turnByBars: { ...on('etude', 100), waltz: { on: true, at: 5 } },
    });

    expect(resumeChangesSince(before, after).turnByBars).toEqual({ waltz: { on: true, at: 5 } });
    expect(resumeChangesSince(after, after).turnByBars).toEqual({});
  });

  it('is forgotten with the piece, and only that piece', () => {
    const state = ResumeState.parse({
      turnByBars: { ...on('etude', 100), waltz: { on: true, at: 5 } },
    });

    expect(pruneResumeForPiece(state, 'etude').turnByBars).toEqual({ waltz: { on: true, at: 5 } });
  });
});
