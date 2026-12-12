import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodayFacts } from '@pcaa/shared';
import type * as Client from '../src/api/client.ts';
import { strings } from '../src/strings.ts';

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

const startSession = vi.hoisted(() => vi.fn());

vi.mock('../src/practice/TimedSession.tsx', () => ({
  useTimedSession: () => ({
    state: null,
    start: startSession,
    next: vi.fn(),
    more: vi.fn(),
    end: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

import { TodaySection } from '../src/library/TodaySection.tsx';
import { readResume } from '../src/resume/resume.ts';

describe('the 2 rounds switch beside the session minutes', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.clear();
    startSession.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is off to begin with, and a session then starts with one round', async () => {
    render(<TodaySection />);
    await screen.findAllByTestId('today-item');
    expect(screen.getByTestId('session-rounds')).not.toBeChecked();
    fireEvent.click(screen.getByTestId('session-start'));
    expect(startSession).toHaveBeenCalledWith(expect.any(Array), 5, 1);
  });

  it('starts a session with two rounds once it is ticked, and remembers it for next time', async () => {
    const view = render(<TodaySection />);
    await screen.findAllByTestId('today-item');
    fireEvent.click(screen.getByTestId('session-rounds'));
    expect(screen.getByTestId('session-rounds')).toBeChecked();
    expect(readResume().sessionRounds).toMatchObject({ on: true });
    fireEvent.click(screen.getByTestId('session-start'));
    expect(startSession).toHaveBeenCalledWith(expect.any(Array), 5, 2);

    view.unmount();
    render(<TodaySection />);
    await screen.findAllByTestId('today-item');
    expect(screen.getByTestId('session-rounds')).toBeChecked();
  });
});

describe('a next-time note under its item', () => {
  const KEY = 'etude/a.mscz/run';
  const keep = (text: string) => {
    localStorage.setItem(
      'pcaa.resume.v2',
      JSON.stringify({ nextTime: { [KEY]: { text, label: '‘Run’ in Etude', at: 5 } } }),
    );
  };

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows the note the player left, inside the item it belongs to', async () => {
    keep('relax the thumb');
    render(<TodaySection />);
    const items = await screen.findAllByTestId('today-item');
    expect(within(items[0]!).getByTestId('today-note')).toHaveTextContent(
      strings.library.today.note('relax the thumb'),
    );
  });

  it('shows nothing for an item whose note was cleared, or never written', async () => {
    keep('');
    render(<TodaySection />);
    await screen.findAllByTestId('today-item');
    expect(screen.queryByTestId('today-note')).toBeNull();
  });
});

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
