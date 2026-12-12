import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bookmark, Piece } from '@pcaa/shared';
import type * as Client from '../src/api/client.ts';

const putBookmarkBest = vi.fn();
const listBests = vi.fn();

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    putBookmarkBest: (...args: unknown[]) => putBookmarkBest(...args) as Promise<Piece>,
    listBests: (...args: unknown[]) => listBests(...args) as Promise<unknown>,
  },
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    settings: { bpm: 100, beatsPerBar: 4, trainer: { enabled: false } },
    running: false,
    tick: null,
    ladder: null,
    startLadder: vi.fn(),
    dismissLadder: vi.fn(),
    toggle: vi.fn(),
  }),
}));

import { SpotControls } from '../src/piece/SpotControls.tsx';
import { readResume } from '../src/resume/resume.ts';
import { strings } from '../src/strings.ts';

const mark = Bookmark.parse({
  id: 'm1',
  name: 'Bars 17-32',
  score: 'etude.pdf',
  page: 2,
  y: 100,
  targetBpm: 120,
  bestBpm: 90,
});
const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  bookmarks: [mark],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

function mount() {
  render(<SpotControls piece={piece} mark={mark} tempo={100} onJump={vi.fn()} onPiece={vi.fn()} />);
}

describe('📈 I managed…', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    putBookmarkBest.mockReset();
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('says it is not faster than the best, saves nothing and does not mark the spot as tried', () => {
    vi.spyOn(window, 'prompt').mockReturnValue('70');
    mount();

    fireEvent.click(screen.getByTestId('spot-record'));

    expect(screen.getByTestId('spot-status')).toHaveTextContent(
      strings.piece.spotNotFaster(mark.name, 90),
    );
    expect(putBookmarkBest).not.toHaveBeenCalled();
    expect(readResume().bitsTried).toEqual({});
  });

  it('saves a faster tempo, says so and marks the spot as tried', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('100');
    putBookmarkBest.mockResolvedValue(piece);
    mount();

    fireEvent.click(screen.getByTestId('spot-record'));

    expect(await screen.findByText(strings.piece.spotSaved(mark.name))).toBeInTheDocument();
    expect(putBookmarkBest).toHaveBeenCalledWith('etude', 'm1', 100);
    expect(Object.keys(readResume().bitsTried)).toHaveLength(1);
  });
});

describe('📈 History on a hard spot', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    listBests.mockReset();
    listBests.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is offered on a hard spot, beside the chip, and opens that spot’s own history', async () => {
    mount();

    const toggle = screen.getByTestId('history-toggle');
    expect(toggle).toHaveTextContent(strings.history.button);
    fireEvent.click(toggle);

    expect(listBests).toHaveBeenCalledWith('etude');
    expect(await screen.findByTestId('history-popover')).toHaveTextContent(
      strings.history.title(mark.name),
    );
    expect(await screen.findByTestId('history-empty')).toBeInTheDocument();
  });

  it('is not offered on a plain bookmark', () => {
    const plain = Bookmark.parse({ id: 'm2', name: 'Coda', score: 'etude.pdf', page: 3, y: 10 });
    render(
      <SpotControls piece={piece} mark={plain} tempo={100} onJump={vi.fn()} onPiece={vi.fn()} />,
    );

    expect(screen.queryByTestId('history-toggle')).not.toBeInTheDocument();
  });
});
