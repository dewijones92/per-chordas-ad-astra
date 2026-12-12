import { describe, expect, it } from 'vitest';
import { BestMark, PracticeSession } from '../src/schemas.ts';

const base = {
  kind: 'best',
  id: 'x1',
  pieceId: 'etude',
  startedAt: '2026-12-12T09:30:00.000Z',
  key: 'etude/etude.pdf/m1',
};

describe('BestMark, the practice-log line that says a best was raised', () => {
  it('holds a tempo for a hard spot', () => {
    const parsed = BestMark.parse({ ...base, bpm: 80 });

    expect(parsed).toMatchObject({ kind: 'best', key: 'etude/etude.pdf/m1', bpm: 80 });
    expect(parsed.speed).toBeUndefined();
  });

  it('holds a speed and the hand for a hard bit', () => {
    const parsed = BestMark.parse({ ...base, key: 'etude/a.mscz/b1', speed: 0.65, hand: 'right' });

    expect(parsed).toMatchObject({ speed: 0.65, hand: 'right' });
    expect(parsed.bpm).toBeUndefined();
  });

  it('carries who only for a second person', () => {
    expect(BestMark.parse({ ...base, bpm: 80 }).who).toBeUndefined();
    expect(BestMark.parse({ ...base, bpm: 80, who: 'wife' }).who).toBe('wife');
    expect(BestMark.safeParse({ ...base, bpm: 80, who: 'Not A Key' }).success).toBe(false);
  });

  it('needs a tempo or a speed, never both and never neither', () => {
    expect(BestMark.safeParse(base).success).toBe(false);
    expect(BestMark.safeParse({ ...base, bpm: 80, speed: 0.8 }).success).toBe(false);
  });

  it('keeps a tempo to 20 to 400 and a speed to the play-along range', () => {
    expect(BestMark.safeParse({ ...base, bpm: 19 }).success).toBe(false);
    expect(BestMark.safeParse({ ...base, bpm: 401 }).success).toBe(false);
    expect(BestMark.safeParse({ ...base, bpm: 80.5 }).success).toBe(false);
    expect(BestMark.safeParse({ ...base, speed: -0.1 }).success).toBe(false);
    expect(BestMark.safeParse({ ...base, speed: 9 }).success).toBe(false);
  });

  it('refuses a hand that is not both, right or left, and a line that is not marked as a best', () => {
    expect(BestMark.safeParse({ ...base, speed: 0.6, hand: 'middle' }).success).toBe(false);
    expect(BestMark.safeParse({ ...base, kind: 'session', bpm: 80 }).success).toBe(false);
    const { kind: _kind, ...unmarked } = base;
    expect(BestMark.safeParse({ ...unmarked, bpm: 80 }).success).toBe(false);
  });

  it('is never a session, and a session is never a best, so neither reader takes the other’s line', () => {
    const session = {
      id: 's1',
      pieceId: 'etude',
      startedAt: '2026-12-12T09:30:00.000Z',
      durationSec: 60,
      bpm: 80,
      note: '',
    };

    expect(PracticeSession.safeParse({ ...base, bpm: 80 }).success).toBe(false);
    expect(BestMark.safeParse(session).success).toBe(false);
  });
});
