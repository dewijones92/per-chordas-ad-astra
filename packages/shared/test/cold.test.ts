import { describe, expect, it } from 'vitest';
import { coldDue } from '../src/cold.ts';
import { ColdTry, HardBit, HardBits } from '../src/schemas.ts';
import {
  coldFor,
  hardBitsFor,
  mergeHardBitsFrom,
  personOf,
  withCold,
} from '../src/store/person.ts';

const owner = personOf('dewi@example.com', 'dewi');
const wife = personOf('wife@example.com', 'dewi');
const sole = personOf(undefined, '');

const bit: HardBit = {
  id: 'b1',
  name: 'The run',
  from: 11,
  to: 15,
  fromBar: 12,
  toBar: 16,
  bestSpeed: 0.6,
};

const first = ColdTry.parse({ day: '2026-12-09', at: '2026-12-09T09:30:00.000Z', speed: 0.65 });
const later = ColdTry.parse({
  day: '2026-12-10',
  at: '2026-12-10T18:00:00.000Z',
  speed: 0.7,
  hand: 'left',
  clean: true,
});

describe('a cold try', () => {
  it('is a day, a moment, a speed, the hand it was played with and, when a judged mode saw it, whether it was clean', () => {
    expect(first).toEqual({
      day: '2026-12-09',
      at: '2026-12-09T09:30:00.000Z',
      speed: 0.65,
      hand: 'both',
    });
    expect(later).toMatchObject({ hand: 'left', clean: true });
  });

  it('refuses a day that is not a date, a moment that is not a timestamp and a speed outside the play-along range', () => {
    const ok = { day: '2026-12-09', at: '2026-12-09T09:30:00.000Z', speed: 0.65 };
    expect(ColdTry.safeParse({ ...ok, day: '9 Dec 2026' }).success).toBe(false);
    expect(ColdTry.safeParse({ ...ok, at: 'today' }).success).toBe(false);
    expect(ColdTry.safeParse({ ...ok, speed: 0.04 }).success).toBe(false);
    expect(ColdTry.safeParse({ ...ok, speed: 2.01 }).success).toBe(false);
    expect(ColdTry.safeParse({ ...ok, hand: 'feet' }).success).toBe(false);
    expect(ColdTry.safeParse({ ...ok, clean: 'yes' }).success).toBe(false);
  });
});

describe('hard bits written before cold tries existed', () => {
  it('still parse, with no cold try', () => {
    const old = HardBits.parse({ files: { 'a.mscz': [bit] } });
    expect(old.files['a.mscz']?.[0]).toEqual(bit);
    expect(old.files['a.mscz']?.[0]).not.toHaveProperty('cold');
  });

  it('keep the owner’s cold try and a second person’s', () => {
    const stored = HardBit.parse({ ...bit, cold: first, coldBy: { wife: later } });
    expect(stored.cold).toEqual(first);
    expect(stored.coldBy?.['wife']).toEqual(later);
  });
});

describe('when a cold try is due', () => {
  it('is due when none is on record, and on a day after the one on record', () => {
    expect(coldDue(undefined, '2026-12-09')).toBe(true);
    expect(coldDue(first, '2026-12-10')).toBe(true);
    expect(coldDue(first, '2027-01-01')).toBe(true);
  });

  it('is not due on the day it was taken, or when the one on record is from a later day', () => {
    expect(coldDue(first, '2026-12-09')).toBe(false);
    expect(coldDue(later, '2026-12-09')).toBe(false);
  });

  it('compares days as dates, so a month or year boundary is the next day', () => {
    const lastDay = { day: '2026-12-31' };
    expect(coldDue(lastDay, '2027-01-01')).toBe(true);
    expect(coldDue({ day: '2026-02-28' }, '2026-03-01')).toBe(true);
    expect(coldDue({ day: '2026-09-30' }, '2026-10-01')).toBe(true);
  });
});

describe('cold tries per person', () => {
  it('files the owner’s, or the sole user’s, beside the bit and a second person’s under their own key', () => {
    expect(withCold(owner, bit, first)).toEqual({ ...bit, cold: first });
    expect(withCold(sole, bit, first)).toEqual({ ...bit, cold: first });
    const hers = withCold(wife, bit, later);
    expect(hers).toEqual({ ...bit, coldBy: { wife: later } });
    expect(hers.cold).toBeUndefined();
  });

  it('reads each person’s own and nothing of anyone else’s', () => {
    const both = withCold(wife, withCold(owner, bit, first), later);
    expect(coldFor(owner, both)).toEqual(first);
    expect(coldFor(wife, both)).toEqual(later);
    expect(coldFor(wife, bit)).toBeUndefined();
    expect(coldFor(personOf('third@example.com', 'dewi'), both)).toBeUndefined();
  });

  it('hands the asker only their own as cold and never the map', () => {
    const both = withCold(wife, withCold(owner, bit, first), later);
    const [mine] = hardBitsFor(owner, [both]);
    const [hers] = hardBitsFor(wife, [both]);
    const [third] = hardBitsFor(personOf('third@example.com', 'dewi'), [both]);
    expect(mine?.cold).toEqual(first);
    expect(hers?.cold).toEqual(later);
    expect(third).not.toHaveProperty('cold');
    for (const seen of [mine, hers, third]) expect(seen).not.toHaveProperty('coldBy');
  });

  it('leaves a list save unable to write a cold try, and keeps the stored ones', () => {
    const stored = [withCold(wife, withCold(owner, bit, first), later)];
    const sent = [
      { ...bit, name: 'Renamed', cold: ColdTry.parse({ ...first, speed: 0.1 }) },
      { ...bit, id: 'n1', name: 'New', cold: first, coldBy: { wife: later } },
    ];
    const merged = mergeHardBitsFrom(wife, sent, stored);
    expect(merged[0]).toMatchObject({ name: 'Renamed', cold: first, coldBy: { wife: later } });
    expect(merged[1]).toMatchObject({ id: 'n1', name: 'New' });
    expect(merged[1]).not.toHaveProperty('cold');
    expect(merged[1]).not.toHaveProperty('coldBy');
  });
});
