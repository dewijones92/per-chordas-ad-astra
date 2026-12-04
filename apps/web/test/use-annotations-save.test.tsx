import type { AnnotationChanges, AnnotationItem } from '@pcaa/shared';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnnotations } from '../src/annotate/use-annotations.ts';

interface Sent {
  changes: AnnotationChanges;
  keepalive: boolean;
  settled: 'pending' | 'resolved' | 'rejected';
  resolve: () => void;
  reject: (error: Error) => void;
}

const sent = vi.hoisted((): Sent[] => []);

vi.mock('../src/api/client.ts', () => ({
  api: {
    getAnnotations: () => Promise.resolve({ version: 1, pages: {} }),
    changeAnnotations: (
      _id: string,
      _file: string,
      changes: AnnotationChanges,
      keepalive: boolean,
    ) =>
      new Promise((resolve, reject) => {
        const entry: Sent = {
          changes,
          keepalive,
          settled: 'pending',
          resolve: () => {
            entry.settled = 'resolved';
            resolve({ version: 1, pages: {} });
          },
          reject: (error) => {
            entry.settled = 'rejected';
            reject(error);
          },
        };
        sent.push(entry);
      }),
    turnPage: () => Promise.resolve({ version: 1, pages: {}, turns: {} }),
    flush: () => Promise.resolve({}),
  },
}));

const stroke = (id: string): AnnotationItem => ({
  kind: 'stamp',
  id,
  colour: '#e63946',
  glyph: '1',
  x: 10,
  y: 10,
  size: 12,
});

const idsPut = (changes: AnnotationChanges): string[] =>
  Object.values(changes.put).flatMap((items) => items.map((item) => item.id));

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('saving drawings when the tab is hidden while a save is in flight', () => {
  beforeEach(() => {
    sent.length = 0;
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('resends a stroke whose save failed once the hide-time save that overlapped it succeeds', async () => {
    const { result } = renderHook(() => useAnnotations('etude', 'etude.pdf'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.load).toBe('ready');

    act(() => {
      result.current.dispatch({ type: 'add', page: 1, item: stroke('a') });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(sent).toHaveLength(1);
    expect(idsPut(sent[0]!.changes)).toEqual(['a']);

    act(() => {
      result.current.dispatch({ type: 'add', page: 1, item: stroke('b') });
    });
    act(() => {
      setVisibility('hidden');
    });
    expect(sent).toHaveLength(2);
    expect(sent[1]!.keepalive).toBe(true);

    await act(async () => {
      sent[0]!.reject(new Error('offline'));
      sent[1]!.resolve();
      await vi.advanceTimersByTimeAsync(60_000);
    });

    const reachedTheServer = sent
      .filter((request) => request.settled === 'resolved')
      .flatMap((request) => idsPut(request.changes));
    expect(reachedTheServer).toContain('a');
  });
});
