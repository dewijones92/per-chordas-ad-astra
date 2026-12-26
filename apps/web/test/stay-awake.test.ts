import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REST_AFTER_MS,
  StayAwake,
  wantsAwake,
  type WakeSentinel,
  type WakeSource,
} from '../src/ui/stay-awake.ts';

class FakeLock implements WakeSentinel {
  released = false;
  release = () => {
    this.released = true;
    return Promise.resolve();
  };
}

describe('keeping the screen on', () => {
  let visible: boolean;
  let locks: FakeLock[];
  let request: WakeSource['request'];
  let awake: StayAwake;

  const settle = () => vi.advanceTimersByTimeAsync(0);
  const on = () => locks.some((lock) => !lock.released);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    visible = true;
    locks = [];
    request = () => {
      const lock = new FakeLock();
      locks.push(lock);
      return Promise.resolve(lock);
    };
    awake = new StayAwake({
      request: () => request(),
      visible: () => visible,
      now: () => Date.now(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is wanted while something plays, or for a while after the last touch', () => {
    expect(wantsAwake({ open: 0, busy: 0 }, 0)).toBe(false);
    expect(wantsAwake({ open: 1, busy: 0 }, REST_AFTER_MS - 1)).toBe(true);
    expect(wantsAwake({ open: 1, busy: 0 }, REST_AFTER_MS)).toBe(false);
    expect(wantsAwake({ open: 0, busy: 1 }, REST_AFTER_MS * 9)).toBe(true);
  });

  it('lets the screen sleep some time after the last touch, and wakes it with the next', async () => {
    const letGo = awake.hold('open');
    await settle();
    expect(on()).toBe(true);
    await vi.advanceTimersByTimeAsync(REST_AFTER_MS - 1000);
    awake.touched();
    await vi.advanceTimersByTimeAsync(REST_AFTER_MS - 1000);
    expect(on()).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(on()).toBe(false);
    awake.touched();
    await settle();
    expect(on()).toBe(true);
    letGo();
    letGo();
    expect(on()).toBe(false);
  });

  it('stays on through a long piece, and until the last one who asked lets go', async () => {
    const piece = awake.hold('open');
    const music = awake.hold('busy');
    await vi.advanceTimersByTimeAsync(REST_AFTER_MS * 3);
    expect(on()).toBe(true);
    expect(locks).toHaveLength(1);
    music();
    expect(on()).toBe(false);
    piece();
  });

  it('asks again when the page comes back, because the browser lets go when it hides', async () => {
    awake.hold('busy');
    await settle();
    visible = false;
    if (locks[0]) locks[0].released = true;
    awake.check();
    await settle();
    expect(locks).toHaveLength(1);
    visible = true;
    awake.check();
    await settle();
    expect(locks).toHaveLength(2);
    expect(on()).toBe(true);
  });

  it('lets go of a lock that comes after it was no longer wanted', async () => {
    const letGo = awake.hold('busy');
    letGo();
    await settle();
    expect(locks).toHaveLength(1);
    expect(on()).toBe(false);
  });

  it('is quiet where the browser has no such lock, or refuses it', async () => {
    request = () => null;
    awake.hold('busy');
    request = () => Promise.reject(new Error('low battery'));
    awake.touched();
    await settle();
    expect(on()).toBe(false);
  });
});
