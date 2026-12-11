import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAsync } from '../src/ui/use-async.ts';

describe('useAsync', () => {
  it('loads, reloads and lets callers update the data', async () => {
    let n = 0;
    const { result } = renderHook(() => useAsync(() => Promise.resolve(++n), 'k'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => {
      expect(result.current.data).toBe(1);
    });
    expect(result.current.loading).toBe(false);
    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.data).toBe(2);
    });
    act(() => {
      result.current.setData((d) => (d ?? 0) + 10);
    });
    expect(result.current.data).toBe(12);
  });

  it('keeps the data when a reload fails, and calls that a refresh failure, not a load failure', async () => {
    let fail = false;
    const { result } = renderHook(() =>
      useAsync(() => (fail ? Promise.reject(new Error('nope')) : Promise.resolve('page')), 'k'),
    );
    await waitFor(() => {
      expect(result.current.data).toBe('page');
    });
    expect(result.current.loadError).toBeNull();

    fail = true;
    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.error).toBe('nope');
    });
    expect(result.current.data).toBe('page');
    expect(result.current.loadError).toBeNull();
  });

  it('calls a failure with nothing to show a load failure, and clears it when a reload works', async () => {
    let fail = true;
    const { result } = renderHook(() =>
      useAsync(() => (fail ? Promise.reject(new Error('nope')) : Promise.resolve('page')), 'k'),
    );
    await waitFor(() => {
      expect(result.current.loadError).toBe('nope');
    });
    expect(result.current.data).toBeUndefined();

    fail = false;
    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.data).toBe('page');
    });
    expect(result.current.loadError).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('reports errors and drops data that belongs to a different key', async () => {
    const { result, rerender } = renderHook(
      ({ key }) =>
        useAsync(
          () => (key === 'bad' ? Promise.reject(new Error('nope')) : Promise.resolve(key)),
          key,
        ),
      {
        initialProps: { key: 'a' },
      },
    );
    await waitFor(() => {
      expect(result.current.data).toBe('a');
    });
    rerender({ key: 'bad' });
    expect(result.current.data).toBeUndefined();
    await waitFor(() => {
      expect(result.current.error).toBe('nope');
    });
  });
});
