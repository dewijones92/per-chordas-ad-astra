import { Piece, versionOf } from '@pcaa/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ChangedApiError } from '../src/api/errors.ts';
import {
  AboutField,
  FolderField,
  NotesEditor,
  TagsField,
  TargetTempoField,
} from '../src/piece/DraftFields.tsx';
import { strings } from '../src/strings.ts';
import { changedElsewhereStore } from '../src/sync/changed-elsewhere.ts';

const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  notes: 'old notes',
  tags: ['study'],
  targetBpm: 100,
  folder: 'Guitar',
  about: 'old words',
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
    old: 'old notes',
    theirs: 'their notes',
    shown: 'their notes',
    render: (onPatch: PatchMock) => render(<NotesEditor piece={piece} onPatch={onPatch} />),
  },
  {
    name: 'tags',
    testId: 'piece-tags',
    text: 'study, scales',
    patch: { tags: ['study', 'scales'] },
    old: ['study'],
    theirs: ['study', 'grade 5'],
    shown: 'study, grade 5',
    render: (onPatch: PatchMock) => render(<TagsField piece={piece} onPatch={onPatch} />),
  },
  {
    name: 'target tempo',
    testId: 'target-bpm',
    text: '120',
    patch: { targetBpm: 120 },
    old: 100,
    theirs: 80,
    shown: '80',
    render: (onPatch: PatchMock) => render(<TargetTempoField piece={piece} onPatch={onPatch} />),
  },
  {
    name: 'folder',
    testId: 'piece-folder-input',
    text: 'Guitar/Tárrega',
    patch: { folder: 'Guitar/Tárrega' },
    old: 'Guitar',
    theirs: 'Waltzes',
    shown: 'Waltzes',
    render: (onPatch: PatchMock) =>
      render(<FolderField piece={piece} onPatch={onPatch} folders={[]} />),
  },
  {
    name: 'about',
    testId: 'piece-about',
    text: 'new words',
    patch: { about: 'new words' },
    old: 'old words',
    theirs: 'their words',
    shown: 'their words',
    render: (onPatch: PatchMock) => render(<AboutField piece={piece} onPatch={onPatch} />),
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
    async ({ testId, text, patch, old, render: mount }) => {
      const onPatch = vi
        .fn<PatchMock>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(undefined);
      mount(onPatch);
      expect(screen.queryByTestId('draft-not-saved')).toBeNull();

      fireEvent.change(screen.getByTestId(testId), { target: { value: text } });
      await settle(DRAFT_PAUSE_MS);

      expect(onPatch).toHaveBeenCalledTimes(1);
      const field = Object.keys(patch)[0] ?? '';
      expect(onPatch).toHaveBeenCalledWith(
        { ...patch, basedOn: { [field]: [versionOf(old)] } },
        false,
      );
      expect(screen.getByTestId('draft-not-saved')).toHaveTextContent(strings.piece.draftNotSaved);

      await settle(2 * DRAFT_PAUSE_MS);

      expect(onPatch).toHaveBeenCalledTimes(2);
      const sent = versionOf(Object.values(patch)[0]);
      expect(onPatch).toHaveBeenLastCalledWith(
        { ...patch, basedOn: { [field]: [versionOf(old), sent] } },
        false,
      );
      expect(screen.queryByTestId('draft-not-saved')).toBeNull();
    },
  );
});

describe('the folder of a piece', () => {
  const folders = ['Guitar', 'Waltzes', 'Waltzes/Slow'];
  const box = () => screen.getByTestId<HTMLInputElement>('piece-folder-input');
  const lastPatch = (onPatch: ReturnType<typeof vi.fn<PatchMock>>) => onPatch.mock.lastCall?.[0];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is picked from the ones there are, or cleared, and saved as null when there is none', async () => {
    const onPatch = vi.fn<PatchMock>().mockResolvedValue(undefined);
    render(<FolderField piece={piece} onPatch={onPatch} folders={folders} />);
    const picks = screen.getAllByTestId('folder-pick');
    expect(picks.map((pick) => pick.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);

    fireEvent.click(screen.getByText(strings.library.folder('Waltzes/Slow')));
    await settle(DRAFT_PAUSE_MS);
    expect(box()).toHaveValue('Waltzes/Slow');
    expect(lastPatch(onPatch)).toMatchObject({ folder: 'Waltzes/Slow' });

    fireEvent.click(screen.getByTestId('folder-clear'));
    await settle(DRAFT_PAUSE_MS);
    expect(box()).toHaveValue('');
    expect(lastPatch(onPatch)).toMatchObject({ folder: null });
  });

  it('is tidied up before it is saved, and one that cannot be saved says why', async () => {
    const onPatch = vi.fn<PatchMock>().mockResolvedValue(undefined);
    render(<FolderField piece={piece} onPatch={onPatch} folders={folders} />);
    fireEvent.change(box(), { target: { value: ' Bach / Suites / ' } });
    await settle(DRAFT_PAUSE_MS);
    expect(lastPatch(onPatch)).toMatchObject({ folder: 'Bach/Suites' });

    fireEvent.change(box(), { target: { value: 'a/b/c/d' } });
    await settle(DRAFT_PAUSE_MS);
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('piece-folder-status')).toHaveTextContent(
      strings.piece.folderInvalid(3, 60),
    );
  });
});

describe('the piece page draft fields when the piece was changed elsewhere', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    changedElsewhereStore.forgetPiece(piece.id);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const refusal = (current: Record<string, unknown>) =>
    new ChangedApiError('Etude changed since this copy was opened', current);
  const box = (testId: string) => screen.getByTestId<HTMLInputElement>(testId);
  const type = async (testId: string, value: string) => {
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
    await settle(DRAFT_PAUSE_MS);
  };
  const press = async (testId: string) => {
    fireEvent.click(screen.getByTestId(testId));
    await settle(DRAFT_PAUSE_MS);
  };
  const refuseOnce = (current: Record<string, unknown>) =>
    vi.fn<PatchMock>().mockRejectedValueOnce(refusal(current)).mockResolvedValue(undefined);

  it.each(fields)(
    'the $name field keeps what was typed, shows the other version, and saves nothing until told',
    async ({ testId, text, patch, theirs, shown, render: mount }) => {
      const field = Object.keys(patch)[0] ?? '';
      const onPatch = refuseOnce({ [field]: theirs });
      mount(onPatch);

      await type(testId, text);
      await settle(60_000);

      expect(onPatch).toHaveBeenCalledTimes(1);
      expect(box(testId)).toHaveValue(field === 'targetBpm' ? Number(text) : text);
      expect(screen.getByTestId('changed-elsewhere')).toHaveAttribute('data-field', field);
      expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent(shown);
      expect(screen.queryByTestId('draft-not-saved')).toBeNull();

      await press('changed-elsewhere-mine');

      expect(onPatch).toHaveBeenCalledTimes(2);
      expect(onPatch).toHaveBeenLastCalledWith(
        { ...patch, basedOn: { [field]: [versionOf(theirs)] } },
        false,
      );
      expect(screen.queryByTestId('changed-elsewhere')).toBeNull();
    },
  );

  it('uses the other version on request, saves nothing, and then saves edits made to it', async () => {
    const onPatch = refuseOnce({ notes: 'their notes' });
    render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'my notes');

    await press('changed-elsewhere-take');
    expect(box('piece-notes')).toHaveValue('their notes');
    expect(onPatch).toHaveBeenCalledTimes(1);

    await type('piece-notes', 'their notes, edited');
    expect(onPatch).toHaveBeenLastCalledWith(
      { notes: 'their notes, edited', basedOn: { notes: [versionOf('their notes')] } },
      false,
    );
  });

  it('keeps both notes, theirs first, and offers that only when both say something', async () => {
    const onPatch = refuseOnce({ notes: 'their notes' });
    const { unmount } = render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'my notes');
    await press('changed-elsewhere-both');
    expect(box('piece-notes')).toHaveValue('their notes\n\nmy notes');
    expect(onPatch).toHaveBeenLastCalledWith(
      { notes: 'their notes\n\nmy notes', basedOn: { notes: [versionOf('their notes')] } },
      false,
    );
    unmount();

    render(<NotesEditor piece={piece} onPatch={refuseOnce({ notes: '' })} />);
    await type('piece-notes', 'my notes');
    expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent(
      strings.changedElsewhere.nothing,
    );
    expect(screen.queryByTestId('changed-elsewhere-both')).toBeNull();
  });

  it('keeps what is typed on while nothing is chosen, and brings it back after leaving the piece', async () => {
    const onPatch = refuseOnce({ notes: 'their notes' });
    const { unmount } = render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'my notes');
    await type('piece-notes', 'my notes, longer');
    unmount();
    expect(onPatch).toHaveBeenCalledTimes(1);

    const newer = { ...piece, notes: 'their notes' };
    render(<NotesEditor piece={newer} onPatch={onPatch} />);
    expect(box('piece-notes')).toHaveValue('my notes, longer');
    expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent('their notes');
    await press('changed-elsewhere-mine');
    expect(onPatch).toHaveBeenLastCalledWith(
      { notes: 'my notes, longer', basedOn: { notes: [versionOf('their notes')] } },
      false,
    );
  });

  it('keeps the refusal of the save sent on leaving the piece', async () => {
    const onPatch = refuseOnce({ notes: 'their notes' });
    const { unmount } = render(<NotesEditor piece={piece} onPatch={onPatch} />);
    fireEvent.change(screen.getByTestId('piece-notes'), { target: { value: 'my notes' } });
    unmount();
    await settle(0);
    expect(changedElsewhereStore.get(piece.id, 'notes')).toMatchObject({
      mine: 'my notes',
      theirs: 'their notes',
      backend: 'local',
    });
  });

  it('saves the other version when it is chosen on a page that opened with something else', async () => {
    changedElsewhereStore.put({
      pieceId: piece.id,
      field: 'notes',
      mine: 'my notes',
      theirs: 'their notes',
      version: versionOf('their notes'),
      backend: 'local',
    });
    const onPatch = vi.fn<PatchMock>().mockResolvedValue(undefined);
    render(<NotesEditor piece={piece} onPatch={onPatch} />);

    await press('changed-elsewhere-take');
    expect(box('piece-notes')).toHaveValue('their notes');
    expect(onPatch).toHaveBeenCalledExactlyOnceWith(
      { notes: 'their notes', basedOn: { notes: [versionOf('their notes')] } },
      false,
    );
  });

  const refuseLater = () => {
    let refuse: (error: Error) => void = () => undefined;
    const first = new Promise<void>((_resolve, reject) => {
      refuse = reject;
    });
    const onPatch = vi.fn<PatchMock>().mockReturnValueOnce(first).mockResolvedValue(undefined);
    const arrive = async (current: Record<string, unknown>) => {
      refuse(refusal(current));
      await settle(0);
    };
    return { onPatch, arrive };
  };

  it.each(fields)(
    'the $name field shows what was typed when the refusal arrives after the piece was reopened',
    async ({ testId, text, patch, theirs, shown, render: mount }) => {
      const field = Object.keys(patch)[0] ?? '';
      const { onPatch, arrive } = refuseLater();
      const { unmount } = mount(onPatch);
      fireEvent.change(screen.getByTestId(testId), { target: { value: text } });
      unmount();
      expect(onPatch).toHaveBeenCalledTimes(1);
      mount(onPatch);
      expect(box(testId).value).not.toBe(text);

      await arrive({ [field]: theirs });

      expect(box(testId).value).toBe(text);
      expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent(shown);
      expect(screen.queryByTestId('changed-elsewhere-earlier')).toBeNull();

      await press('changed-elsewhere-mine');
      expect(box(testId).value).toBe(text);
      expect(onPatch).toHaveBeenCalledTimes(2);
      expect(onPatch).toHaveBeenLastCalledWith(
        { ...patch, basedOn: { [field]: [versionOf(theirs)] } },
        false,
      );
    },
  );

  it.each(fields)(
    'the $name field keeps what was typed before and after the piece was reopened',
    async ({ testId, text, patch, theirs, render: mount }) => {
      const field = Object.keys(patch)[0] ?? '';
      const later = field === 'targetBpm' ? '90' : 'typed later';
      const { onPatch, arrive } = refuseLater();
      const { unmount } = mount(onPatch);
      fireEvent.change(screen.getByTestId(testId), { target: { value: text } });
      unmount();
      mount(onPatch);
      fireEvent.change(screen.getByTestId(testId), { target: { value: later } });

      await arrive({ [field]: theirs });
      await settle(60_000);

      expect(onPatch).toHaveBeenCalledTimes(1);
      expect(box(testId).value).toBe(later);
      expect(screen.getByTestId('changed-elsewhere-earlier')).toHaveTextContent(text);

      await press('changed-elsewhere-put-back');
      expect(box(testId).value).toBe(text);
      expect(screen.getByTestId('changed-elsewhere-earlier')).toHaveTextContent(later);
      expect(onPatch).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps all three notes when two were typed here and one elsewhere', async () => {
    const { onPatch, arrive } = refuseLater();
    const { unmount } = render(<NotesEditor piece={piece} onPatch={onPatch} />);
    fireEvent.change(box('piece-notes'), { target: { value: 'my notes' } });
    unmount();
    render(<NotesEditor piece={piece} onPatch={onPatch} />);
    fireEvent.change(box('piece-notes'), { target: { value: 'typed later' } });
    await arrive({ notes: 'their notes' });

    await press('changed-elsewhere-both');
    expect(box('piece-notes')).toHaveValue('their notes\n\nmy notes\n\ntyped later');
    expect(screen.queryByTestId('changed-elsewhere')).toBeNull();
  });

  it('shows the refused text when what was typed after reopening is already stored', async () => {
    const { onPatch, arrive } = refuseLater();
    const { unmount } = render(<NotesEditor piece={piece} onPatch={onPatch} />);
    fireEvent.change(box('piece-notes'), { target: { value: 'my notes' } });
    unmount();
    render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'typed later');
    expect(onPatch).toHaveBeenCalledTimes(2);

    await arrive({ notes: 'typed later' });
    expect(box('piece-notes')).toHaveValue('my notes');
    expect(screen.getByTestId('changed-elsewhere-theirs')).toHaveTextContent('typed later');
  });

  it('says nothing when its own later save is the one that is stored', async () => {
    const waiting: { reject: (error: Error) => void }[] = [];
    const onPatch = vi.fn<PatchMock>(
      () =>
        new Promise((_resolve, reject) => {
          waiting.push({ reject });
        }),
    );
    render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'one');
    await type('piece-notes', 'one two');
    expect(onPatch).toHaveBeenCalledTimes(2);

    waiting[0]?.reject(refusal({ notes: 'one two' }));
    await settle(0);

    expect(screen.queryByTestId('changed-elsewhere')).toBeNull();
    expect(screen.queryByTestId('draft-not-saved')).toBeNull();
  });

  it('still calls an ordinary failure a save to try again', async () => {
    const onPatch = vi.fn<PatchMock>().mockRejectedValue(new ApiError(409, 'busy'));
    render(<NotesEditor piece={piece} onPatch={onPatch} />);
    await type('piece-notes', 'my notes');
    expect(screen.getByTestId('draft-not-saved')).toBeInTheDocument();
    expect(screen.queryByTestId('changed-elsewhere')).toBeNull();
  });
});
