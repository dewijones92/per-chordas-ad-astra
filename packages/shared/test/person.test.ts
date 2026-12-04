import { describe, expect, it } from 'vitest';
import { personFromEmail, type HardBit } from '../src/schemas.ts';
import {
  bestFor,
  hardBitsFor,
  mergeHardBitsFrom,
  personOf,
  withBest,
} from '../src/store/person.ts';

describe('personFromEmail', () => {
  it('names a person by the part of their email before the @, lower-cased and file-safe', () => {
    expect(personFromEmail('Dewi.Jones92@gmail.com')).toBe('dewi.jones92');
    expect(personFromEmail(' Someone+Music@example.com ')).toBe('someone-music');
    expect(personFromEmail('__x@example.com')).toBe('x');
    expect(personFromEmail('')).toBeNull();
    expect(personFromEmail(undefined)).toBeNull();
    expect(personFromEmail('@example.com')).toBeNull();
  });
});

describe('hard bit best speeds per hand', () => {
  const owner = personOf('dewi@example.com', 'dewi');
  const wife = personOf('wife@example.com', 'dewi');
  const bit: HardBit = {
    id: 'b1',
    name: 'The run',
    from: 11,
    to: 15,
    fromBar: 12,
    toBar: 16,
    bestSpeed: 0.6,
  };

  it('keeps the owner’s right and left bests beside the hands-together best', () => {
    const raised = withBest(owner, withBest(owner, bit, 0.85, 'right'), 0.7, 'left');
    expect(raised).toMatchObject({ bestSpeed: 0.6, bestHand: { right: 0.85, left: 0.7 } });
    expect(raised.bestHandBy).toBeUndefined();
    expect(bestFor(owner, raised, 'right')).toBe(0.85);
    expect(bestFor(owner, raised, 'left')).toBe(0.7);
    expect(bestFor(owner, raised, 'both')).toBe(0.6);
    expect(bestFor(owner, raised)).toBe(0.6);
  });

  it('counts a best with no hand named as the hands-together best', () => {
    const raised = withBest(owner, bit, 0.7);
    expect(raised.bestSpeed).toBe(0.7);
    expect(raised.bestHand).toBeUndefined();
  });

  it('files another person’s hand bests under their own key, never the owner’s', () => {
    const raised = withBest(wife, bit, 0.5, 'left');
    expect(raised.bestHandBy).toEqual({ wife: { left: 0.5 } });
    expect(raised.bestHand).toBeUndefined();
    expect(raised.bestSpeed).toBe(0.6);
    expect(bestFor(wife, raised, 'left')).toBe(0.5);
    expect(bestFor(wife, raised, 'right')).toBe(0);
    expect(bestFor(owner, raised, 'left')).toBe(0);
    const both = withBest(wife, raised, 0.45, 'right');
    expect(both.bestHandBy).toEqual({ wife: { left: 0.5, right: 0.45 } });
  });

  it('hands each person their own hand bests, and old data has none', () => {
    const stored = withBest(wife, withBest(owner, bit, 0.9, 'right'), 0.4, 'right');
    const mine = hardBitsFor(owner, [stored])[0];
    expect(mine?.bestHand).toEqual({ right: 0.9 });
    expect(mine?.bestHandBy).toBeUndefined();
    const hers = hardBitsFor(wife, [stored])[0];
    expect(hers?.bestHand).toEqual({ right: 0.4 });
    expect(hers?.bestHandBy).toBeUndefined();
    expect(hers?.bestSpeed).toBe(0);
    const old = hardBitsFor(wife, [bit])[0];
    expect(old?.bestHand).toBeUndefined();
    expect(bestFor(owner, bit, 'right')).toBe(0);
    expect(bestFor(wife, bit, 'left')).toBe(0);
  });

  it('keeps the stored hand bests when a list names a bit again, and files the sender’s own for a new one', () => {
    const stored = withBest(owner, bit, 0.85, 'right');
    const named = mergeHardBitsFrom(
      owner,
      [{ ...bit, bestSpeed: 0, bestHand: { right: 0.1 } }],
      [stored],
    );
    expect(named[0]).toMatchObject({ bestSpeed: 0.6, bestHand: { right: 0.85 } });
    const added = mergeHardBitsFrom(
      wife,
      [{ ...bit, id: 'b2', bestSpeed: 0.3, bestHand: { left: 0.2 } }],
      [stored],
    );
    expect(added[1]).toMatchObject({ id: 'b2', bestSpeed: 0, best: { wife: 0.3 } });
    expect(added[1]?.bestHandBy).toEqual({ wife: { left: 0.2 } });
    expect(added[1]?.bestHand).toBeUndefined();
  });
});
