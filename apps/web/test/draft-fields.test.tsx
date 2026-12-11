import { Piece } from '@pcaa/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotesEditor, TagsField, TargetTempoField } from '../src/piece/DraftFields.tsx';
import { strings } from '../src/strings.ts';

const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  notes: 'old notes',
  tags: ['study'],
  targetBpm: 100,
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const DRAFT_PAUSE_MS = 900;

type PatchMock = (patch: unknown, keepalive?: boolean) => Promise<void>;

const settle = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
};

const fields = [
  {
    name: 'notes',
    testId: 'piece-notes',
    text: 'new notes',
    patch: { notes: 'new notes' },
    render: (onPatch: PatchMock) => render(<NotesEditor piece={piece} onPatch={onPatch} />),
  },
  {
    name: 'tags',
    testId: 'piece-tags',
    text: 'study, scales',
    patch: { tags: ['study', 'scales'] },
    render: (onPatch: PatchMock) => render(<TagsField piece={piece} onPatch={onPatch} />),
  },
  {
    name: 'target tempo',
    testId: 'target-bpm',
    text: '120',
    patch: { targetBpm: 120 },
    render: (onPatch: PatchMock) => render(<TargetTempoField piece={piece} onPatch={onPatch} />),
  },
];

describe('the piece page draft fields when a save fails', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(fields)(
    'the $name field says so, and says nothing once a retry works',
    async ({ testId, text, patch, render: mount }) => {
      const onPatch = vi
        .fn<PatchMock>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      mount(onPatch);
      expect(screen.queryByTestId('draft-not-saved')).toBeNull();

      fireEvent.change(screen.getByTestId(testId), { target: { value: text } });
      await settle(DRAFT_PAUSE_MS);

      expect(onPatch).toHaveBeenCalledTimes(1);
      expect(onPatch).toHaveBeenCalledWith(patch, false);
      expect(screen.getByTestId('draft-not-saved')).toHaveTextContent(strings.piece.draftNotSaved);

      await settle(2 * DRAFT_PAUSE_MS);

      expect(onPatch).toHaveBeenCalledTimes(2);
      expect(onPatch).toHaveBeenLastCalledWith(patch, false);
      expect(screen.queryByTestId('draft-not-saved')).toBeNull();
    },
  );
});
