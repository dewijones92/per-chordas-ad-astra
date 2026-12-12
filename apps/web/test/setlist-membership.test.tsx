import type { Setlists, Slug } from '@pcaa/shared';
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  membershipStatusText,
  useSetlistMembership,
  withMembership,
} from '../src/setlists/membership.ts';
import type { AsyncState } from '../src/ui/use-async.ts';

const client = vi.hoisted(() => ({
  addToSetlist: vi.fn(),
  removeFromSetlist: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({ api: client }));

const alpha = 'alpha' as Slug;
const beta = 'beta' as Slug;
const gamma = 'gamma' as Slug;
const delta = 'delta' as Slug;
const warm = { id: 'warm', name: 'Warm-ups' };
const START: Setlists = {
  setlists: [
    { id: 'warm', name: 'Warm-ups', pieceIds: [alpha, beta, gamma] },
    { id: 'gig', name: 'Gig', pieceIds: [gamma] },
  ],
};

const membersOf = (lists: Setlists | undefined, id: string) =>
  lists?.setlists.find((s) => s.id === id)?.pieceIds;

function harness() {
  return renderHook(() => {
    const [data, setData] = useState<Setlists | undefined>(START);
    const reload = vi.fn();
    const state: AsyncState<Setlists> = {
      data,
      error: null,
      loadError: null,
      loading: false,
      reload,
      setData: (update) => {
        setData((current) => update(current));
      },
    };
    return { data, ...useSetlistMembership(state) };
  });
}

function pending<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('withMembership', () => {
  it('adds a piece to the end of one setlist and leaves the others and the input alone', () => {
    const next = withMembership(START, 'gig', alpha, true);
    expect(membersOf(next, 'gig')).toEqual(['gamma', 'alpha']);
    expect(membersOf(next, 'warm')).toEqual(['alpha', 'beta', 'gamma']);
    expect(membersOf(START, 'gig')).toEqual(['gamma']);
  });

  it('puts a piece back at the place it had, and never adds one twice', () => {
    const without = withMembership(START, 'warm', beta, false);
    expect(membersOf(without, 'warm')).toEqual(['alpha', 'gamma']);
    expect(membersOf(withMembership(without, 'warm', beta, true, 1), 'warm')).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(membersOf(withMembership(START, 'warm', alpha, true), 'warm')).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
  });

  it('leaves everything alone for a setlist that is not there', () => {
    expect(withMembership(START, 'vanished', alpha, true)).toEqual(START);
  });
});

describe('changing one setlist membership', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    client.addToSetlist.mockReset();
    client.removeFromSetlist.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the tick at once, says it is saving, then says it is saved', async () => {
    const save = pending<Setlists>();
    client.addToSetlist.mockReturnValue(save.promise);
    const { result } = harness();

    act(() => {
      result.current.change(warm.id, warm.name, delta, true);
    });
    expect(client.addToSetlist).toHaveBeenCalledExactlyOnceWith('warm', 'delta');
    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'beta', 'gamma', 'delta']);
    expect(result.current.status.kind).toBe('saving');
    expect(membershipStatusText(result.current.status)).toMatch(/^⏳.*Warm-ups/);

    await act(async () => {
      save.resolve(START);
      await save.promise;
    });
    expect(result.current.status.kind).toBe('done');
    expect(membershipStatusText(result.current.status)).toMatch(/^✅.*Warm-ups/);
    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('puts a refused tick back and says why', async () => {
    const save = pending<Setlists>();
    client.addToSetlist.mockReturnValue(save.promise);
    const { result } = harness();

    act(() => {
      result.current.change(warm.id, warm.name, delta, true);
    });
    await act(async () => {
      save.reject(new Error('Server on fire'));
      await save.promise.catch(() => undefined);
    });

    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'beta', 'gamma']);
    expect(result.current.status.kind).toBe('failed');
    expect(membershipStatusText(result.current.status)).toMatch(/^❌.*Warm-ups.*Server on fire/);
  });

  it('puts a refused removal back where it was', async () => {
    const save = pending<Setlists>();
    client.removeFromSetlist.mockReturnValue(save.promise);
    const { result } = harness();

    act(() => {
      result.current.change(warm.id, warm.name, beta, false);
    });
    expect(client.removeFromSetlist).toHaveBeenCalledExactlyOnceWith('warm', 'beta');
    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'gamma']);

    await act(async () => {
      save.reject(new Error('offline'));
      await save.promise.catch(() => undefined);
    });
    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'beta', 'gamma']);
    expect(membershipStatusText(result.current.status)).toMatch(/^❌/);
  });

  it('keeps a second tick that was made while the first was out when the first is refused', async () => {
    const first = pending<Setlists>();
    const second = pending<Setlists>();
    client.addToSetlist.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result } = harness();

    act(() => {
      result.current.change('warm', 'Warm-ups', delta, true);
    });
    act(() => {
      result.current.change('gig', 'Gig', alpha, true);
    });
    await act(async () => {
      first.reject(new Error('offline'));
      await first.promise.catch(() => undefined);
    });
    expect(membersOf(result.current.data, 'warm')).toEqual(['alpha', 'beta', 'gamma']);
    expect(membersOf(result.current.data, 'gig')).toEqual(['gamma', 'alpha']);
  });

  it('forgets an old failure when the next change works', async () => {
    client.addToSetlist.mockRejectedValueOnce(new Error('offline'));
    client.addToSetlist.mockResolvedValueOnce(START);
    const { result } = harness();

    await act(async () => {
      result.current.change(warm.id, warm.name, delta, true);
      await Promise.resolve();
    });
    expect(result.current.status.kind).toBe('failed');

    await act(async () => {
      result.current.change(warm.id, warm.name, delta, true);
      await Promise.resolve();
    });
    expect(result.current.status.kind).toBe('done');
  });
});
