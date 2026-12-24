import {
  changedElsewhere,
  type BasedOn,
  type Setlist,
  type Setlists,
  type Slug,
} from '@pcaa/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangedApiError } from '../src/api/errors.ts';
import { heldEdits } from '../src/setlists/held-edits.ts';
import { useSetlistEdits } from '../src/setlists/use-setlist-edits.ts';
import type { AsyncState } from '../src/ui/use-async.ts';

const client = vi.hoisted(() => ({ putSetlists: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({
  api: client,
  AuthExpiredError: class AuthExpiredError extends Error {},
  IS_STATIC_MODE: false,
}));

const warm = (name: string, pieceIds: string[] = ['alpha', 'beta']): Setlist => ({
  id: 'warm',
  name,
  pieceIds: pieceIds as Slug[],
});
const lists = (...setlists: Setlist[]): Setlists => ({ setlists });

describe('changing setlists on the library page', () => {
  let stored: Setlists;
  let answers: (() => Promise<void>)[];

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    stored = lists(warm('Daily'));
    answers = [];
    client.putSetlists.mockReset();
    client.putSetlists.mockImplementation(async (next: Setlists, basedOn: BasedOn) => {
      await answers.shift()?.();
      if (changedElsewhere(stored, next, basedOn))
        throw new ChangedApiError('The setlists changed', { ...stored });
      stored = next;
      return next;
    });
  });
  afterEach(() => {
    heldEdits.clear();
    vi.restoreAllMocks();
  });

  function openLibrary() {
    const reload = vi.fn();
    const { result } = renderHook(() => {
      const [data, setData] = useState<Setlists | undefined>(stored);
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
      return { data, ...useSetlistEdits(state) };
    });
    return { result, reload };
  }

  const offline = () => Promise.reject(new Error('offline'));

  it('does not hold a change that was made while Do it again was still saving', async () => {
    heldEdits.add({ kind: 'rename', list: warm('Old name'), name: 'Morning' });
    let answer: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    answers = [() => slow];
    const { result } = openLibrary();

    let doing: Promise<unknown> = Promise.resolve();
    act(() => {
      doing = result.current.doHeldAgain();
    });
    expect(result.current.data).toEqual(lists(warm('Morning')));

    const beta = { id: 'beta' as Slug, title: 'Beta' };
    act(() => {
      result.current.saveEdit({ kind: 'move', list: warm('Morning'), piece: beta, delta: -1 });
    });
    await act(async () => {
      answer();
      await doing;
    });

    await waitFor(() => {
      expect(stored).toEqual(lists(warm('Morning', ['beta', 'alpha'])));
    });
    expect(result.current.data).toEqual(stored);
    expect(heldEdits.getSnapshot()).toEqual([]);
  });

  it('shows what was saved when a later held change fails, and the next try is not held', async () => {
    heldEdits.add({ kind: 'rename', list: warm('Old name'), name: 'Morning' });
    heldEdits.add({ kind: 'rename', list: warm('Old name'), name: 'Evening' });
    answers = [() => Promise.resolve(), offline];
    const { result, reload } = openLibrary();

    await act(async () => {
      expect(await result.current.doHeldAgain()).toHaveLength(1);
    });
    expect(result.current.data).toEqual(lists(warm('Morning')));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(heldEdits.getSnapshot()).toHaveLength(1);

    await act(async () => {
      expect(await result.current.doHeldAgain()).toEqual([]);
    });
    expect(stored).toEqual(lists(warm('Evening')));
    expect(result.current.data).toEqual(stored);
    expect(heldEdits.getSnapshot()).toEqual([]);
  });

  it('puts an ordinary change back when it cannot be saved, also when loading again fails', async () => {
    answers = [offline];
    const { result, reload } = openLibrary();
    act(() => {
      result.current.saveEdit({ kind: 'rename', list: warm('Daily'), name: 'Morning' });
    });
    expect(result.current.data).toEqual(lists(warm('Morning')));
    await waitFor(() => {
      expect(result.current.data).toEqual(lists(warm('Daily')));
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
