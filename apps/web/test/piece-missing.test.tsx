import { Piece, versionOf } from '@pcaa/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { ApiError } from '../src/api/errors.ts';

const getPiece = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    getPiece,
    listSessions: vi.fn(() => Promise.resolve([])),
    getSetlists: vi.fn(() => Promise.resolve({ setlists: [] })),
    forgetResumePiece: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock('../src/score/ScoreViewer.tsx', () => ({ ScoreViewer: () => null }));
vi.mock('../src/music/PlayAlong.tsx', () => ({ PlayAlong: () => null }));
vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    running: false,
    tick: null,
    played: 0,
    settings: { bpm: 100, beatsPerBar: 4 },
    setBpm: vi.fn(),
  }),
  useSpaceForMetronome: vi.fn(),
}));

import { NotesEditor } from '../src/piece/DraftFields.tsx';
import { PiecePage } from '../src/piece/PiecePage.tsx';
import { staticStorage } from '../src/storage/static-backend.ts';
import { changedElsewhereStore } from '../src/sync/changed-elsewhere.ts';

const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  notes: 'their notes',
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

describe('a piece that cannot be found while text typed for it is not saved', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    getPiece.mockRejectedValue(new ApiError(404, 'no piece etude'));
    changedElsewhereStore.put({
      pieceId: 'etude',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
    });
  });
  afterEach(() => {
    changedElsewhereStore.forgetPiece('etude');
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('keeps the text and shows it, and the piece has it in the box once it opens', async () => {
    const { unmount } = render(<PiecePage id="etude" />);
    expect(await screen.findByTestId('changed-elsewhere-kept-text')).toHaveTextContent('my notes');
    expect(changedElsewhereStore.get('etude', 'notes')).toMatchObject({ mine: 'my notes' });
    unmount();

    render(<NotesEditor piece={piece} onPatch={vi.fn(() => Promise.resolve())} />);
    expect(screen.getByTestId('piece-notes')).toHaveValue('my notes');
    expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent('their notes');
  });

  it('leads back to browser storage when the text was typed there and Google Drive is open', async () => {
    const snapshot = { ...staticStorage.getSnapshot(), backend: 'drive' as const };
    vi.spyOn(staticStorage, 'getSnapshot').mockReturnValue(snapshot);
    const toBrowser = vi.spyOn(staticStorage, 'disconnectDrive').mockReturnValue(undefined);
    changedElsewhereStore.put({
      pieceId: 'etude',
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
      backend: 'local',
    });
    render(<PiecePage id="etude" />);
    fireEvent.click(await screen.findByTestId('changed-elsewhere-to-browser'));
    expect(toBrowser).toHaveBeenCalledTimes(1);
    expect(changedElsewhereStore.get('etude', 'notes')).toMatchObject({ mine: 'my notes' });
  });

  it('drops the text only when told to, so a deleted piece does not warn for ever', async () => {
    render(<PiecePage id="etude" />);
    fireEvent.click(await screen.findByTestId('changed-elsewhere-throw-away'));
    expect(screen.queryByTestId('changed-elsewhere-kept')).toBeNull();
    expect(changedElsewhereStore.getSnapshot()).toEqual([]);
  });
});
