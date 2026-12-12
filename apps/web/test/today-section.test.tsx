import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodayFacts } from '@pcaa/shared';
import type * as Client from '../src/api/client.ts';

const facts: TodayFacts = {
  pieces: [
    {
      id: 'etude',
      title: 'Etude',
      pinned: false,
      targetBpm: null,
      lastPractisedAt: null,
      bestBpm: null,
      bits: [{ file: 'a.mscz', id: 'run', name: 'Run', fromBar: 1, toBar: 4, bestSpeed: 0.3 }],
      spots: [],
      tags: [],
    },
  ],
} as unknown as TodayFacts;

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: { getToday: vi.fn(() => Promise.resolve(facts)) },
}));

vi.mock('../src/practice/TimedSession.tsx', () => ({
  useTimedSession: () => ({
    state: null,
    start: vi.fn(),
    next: vi.fn(),
    more: vi.fn(),
    end: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

import { TodaySection } from '../src/library/TodaySection.tsx';

describe('Practise today left open past midnight', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 23, 55));
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('takes an item off the list when it is marked done after the day changed', async () => {
    render(<TodaySection />);
    expect(await screen.findAllByTestId('today-item')).toHaveLength(1);

    vi.setSystemTime(new Date(2026, 11, 10, 0, 5));
    fireEvent.click(screen.getByTestId('today-done'));

    expect(screen.queryAllByTestId('today-item')).toHaveLength(0);
    expect(screen.queryByTestId('today')).toBeNull();
  });
});
