import { describe, expect, it, vi } from 'vitest';
import { nextBag, ShuffleRun, ShuffleStore } from '../src/music/shuffle-bag.ts';

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IN_ORDER = () => 0.99;
const IDS = ['a', 'b', 'c', 'd', 'e'];

describe('a bag of hard bits', () => {
  it('holds every bit exactly once, in a shuffled order', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (let size = 1; size <= IDS.length; size++) {
        const ids = IDS.slice(0, size);
        const bag = nextBag(ids, null, seeded(seed));
        expect([...bag].sort()).toEqual(ids);
      }
    }
  });

  it('does not change the list it was given', () => {
    const ids = ['a', 'b', 'c'];
    nextBag(ids, null, seeded(3));
    expect(ids).toEqual(['a', 'b', 'c']);
  });

  it('actually shuffles: different seeds give more than one order', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) orders.add(nextBag(IDS, null, seeded(seed)).join(''));
    expect(orders.size).toBeGreaterThan(10);
  });

  it('never starts with the bit that was just played', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (let size = 2; size <= IDS.length; size++) {
        const ids = IDS.slice(0, size);
        for (const last of ids) expect(nextBag(ids, last, seeded(seed))[0]).not.toBe(last);
      }
    }
  });

  it('swaps the repeated first bit for another one when the shuffle would have repeated it', () => {
    expect(nextBag(['a', 'b', 'c'], null, IN_ORDER)).toEqual(['a', 'b', 'c']);
    expect(nextBag(['a', 'b', 'c'], 'a', IN_ORDER)).toEqual(['c', 'b', 'a']);
    expect(nextBag(['a', 'b', 'c'], 'b', IN_ORDER)).toEqual(['a', 'b', 'c']);
  });

  it('plays the one bit again when it is the only one', () => {
    expect(nextBag(['a'], 'a', seeded(1))).toEqual(['a']);
    expect(nextBag([], null, seeded(1))).toEqual([]);
  });
});

describe('a run of shuffled hard bits', () => {
  it('stays on a bit for its passes, then moves to the next in the bag, counting the bits still to come', () => {
    const run = new ShuffleRun(['a', 'b', 'c'], 2, IN_ORDER);
    expect(run.step).toEqual({ bit: 'a', pass: 1, left: 2 });
    expect(run.advance()).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(run.advance()).toEqual({ bit: 'b', pass: 1, left: 1 });
    expect(run.advance()).toEqual({ bit: 'b', pass: 2, left: 1 });
    expect(run.advance()).toEqual({ bit: 'c', pass: 1, left: 0 });
    expect(run.advance()).toEqual({ bit: 'c', pass: 2, left: 0 });
    expect(run.advance()).toEqual({ bit: 'a', pass: 1, left: 2 });
    expect(run.step).toEqual({ bit: 'a', pass: 1, left: 2 });
  });

  it('plays every bit once per bag and never the same bit twice in a row across bags', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (let size = 2; size <= IDS.length; size++) {
        const ids = IDS.slice(0, size);
        const run = new ShuffleRun(ids, 1, seeded(seed));
        const played = [run.step.bit];
        for (let i = 1; i < size * 6; i++) played.push(run.advance().bit);
        for (let round = 0; round < 6; round++)
          expect(played.slice(round * size, (round + 1) * size).sort()).toEqual(ids);
        played.forEach((bit, i) => {
          if (i > 0) expect(bit).not.toBe(played[i - 1]);
        });
      }
    }
  });

  it('keeps going with the one bit that is left, a bit still counts its passes', () => {
    const run = new ShuffleRun(['a'], 2, seeded(1));
    expect(run.step).toEqual({ bit: 'a', pass: 1, left: 0 });
    expect(run.advance()).toEqual({ bit: 'a', pass: 2, left: 0 });
    expect(run.advance()).toEqual({ bit: 'a', pass: 1, left: 0 });
  });

  it('takes a new number of passes at once: fewer moves on at the next wrap, more stays', () => {
    const fewer = new ShuffleRun(['a', 'b'], 3, IN_ORDER);
    fewer.advance();
    expect(fewer.step).toEqual({ bit: 'a', pass: 2, left: 1 });
    fewer.setPasses(1);
    expect(fewer.advance()).toEqual({ bit: 'b', pass: 1, left: 0 });

    const more = new ShuffleRun(['a', 'b'], 1, IN_ORDER);
    more.setPasses(4);
    expect(more.advance()).toEqual({ bit: 'a', pass: 2, left: 1 });
  });

  it('forgets a deleted bit from the rest of the bag, and moves on at once when it was the one playing', () => {
    const run = new ShuffleRun(['a', 'b', 'c', 'd'], 2, IN_ORDER);
    expect(run.sync(['a', 'b', 'd'])).toBe(false);
    expect(run.step).toEqual({ bit: 'a', pass: 1, left: 2 });
    expect(run.advance()).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(run.advance()).toEqual({ bit: 'b', pass: 1, left: 1 });
    expect(run.sync(['a', 'd'])).toBe(true);
    expect(run.step).toEqual({ bit: 'd', pass: 1, left: 0 });
    expect(run.advance().bit).toBe('d');
    const next = run.advance();
    expect(next.bit).toBe('a');
    expect(run.advance()).toEqual({ bit: 'a', pass: 2, left: 1 });
  });

  it('puts a bit saved while shuffling into the next bag', () => {
    const run = new ShuffleRun(['a', 'b'], 1, IN_ORDER);
    expect(run.sync(['a', 'b', 'c'])).toBe(false);
    expect(run.advance()).toEqual({ bit: 'b', pass: 1, left: 0 });
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) seen.add(run.advance().bit);
    expect([...seen].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('the shuffle shown on the page', () => {
  it('needs two bits to start, and says nothing is on until then', () => {
    const store = new ShuffleStore();
    expect(store.start(['a'], 3, IN_ORDER)).toBeNull();
    expect(store.getSnapshot().on).toBe(false);
    expect(store.start([], 3, IN_ORDER)).toBeNull();
    expect(store.getSnapshot().on).toBe(false);
  });

  it('starts on a bit, follows each wrap and tells the page every time', () => {
    const store = new ShuffleStore();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.start(['a', 'b', 'c'], 2, IN_ORDER)).toEqual({ bit: 'a', pass: 1, left: 2 });
    expect(store.getSnapshot()).toMatchObject({ on: true, bit: 'a', pass: 1, passes: 2, left: 2 });
    expect(listener).toHaveBeenCalledTimes(1);

    expect(store.advance()).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(store.advance()).toEqual({ bit: 'b', pass: 1, left: 1 });
    expect(store.getSnapshot()).toMatchObject({ on: true, bit: 'b', pass: 1, passes: 2, left: 1 });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('gives a new snapshot each time something changes, and the same one when nothing did', () => {
    const store = new ShuffleStore();
    const off = store.getSnapshot();
    expect(store.getSnapshot()).toBe(off);
    store.start(['a', 'b'], 3, IN_ORDER);
    const on = store.getSnapshot();
    expect(on).not.toBe(off);
    expect(store.getSnapshot()).toBe(on);
    store.setPasses(3);
    expect(store.getSnapshot()).toBe(on);
    store.setPasses(5);
    expect(store.getSnapshot().passes).toBe(5);
  });

  it('stops with a reason, and a stop when it was not on changes nothing', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const store = new ShuffleStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.stop('nothing was on');
    expect(listener).not.toHaveBeenCalled();
    store.start(['a', 'b'], 3, IN_ORDER);
    store.stop('the user picked a bit');
    expect(store.getSnapshot()).toMatchObject({ on: false, bit: null });
    expect(info.mock.calls.some(([line]) => String(line).startsWith('dewidebug shuffle off'))).toBe(
      true,
    );
    expect(store.advance()).toBeNull();
    info.mockRestore();
  });

  it('moves on once per wrap, however many times the same wrap is planned', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const store = new ShuffleStore();
    store.start(['a', 'b', 'c'], 2, IN_ORDER);
    expect(store.advanceAt(10)).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(store.advanceAt(10)).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(store.advanceAt(10.0000001)).toEqual({ bit: 'a', pass: 2, left: 2 });
    expect(store.advanceAt(12)).toEqual({ bit: 'b', pass: 1, left: 1 });
    store.stop('done');
    expect(store.advanceAt(14)).toBeNull();
    info.mockRestore();
  });

  it('turns itself off when a delete leaves fewer than two bits', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const store = new ShuffleStore();
    store.start(['a', 'b', 'c'], 3, IN_ORDER);
    store.sync(['a', 'c']);
    expect(store.getSnapshot().on).toBe(true);
    store.sync(['c']);
    expect(store.getSnapshot().on).toBe(false);
    info.mockRestore();
  });

  it('moves on at once, telling the page, when the bit playing is deleted', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const store = new ShuffleStore();
    store.start(['a', 'b', 'c'], 3, IN_ORDER);
    store.sync(['b', 'c']);
    expect(store.getSnapshot()).toMatchObject({ on: true, bit: 'b', pass: 1, left: 1 });
    info.mockRestore();
  });
});
