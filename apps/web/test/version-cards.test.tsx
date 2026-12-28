import { Piece, versionOf } from '@pcaa/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { ChangedApiError } from '../src/api/errors.ts';

const patchPiece = vi.hoisted(() => vi.fn());
const getPiece = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    patchPiece,
    getPiece,
    resolveFileUrl: vi.fn((id: string, file: string) => Promise.resolve(`/files/${id}/${file}`)),
  },
}));

import { pauseRecording } from '../src/piece/version-recording.ts';
import { VersionCards } from '../src/piece/VersionCards.tsx';
import { strings } from '../src/strings.ts';

const piece = Piece.parse({
  id: 'waltz',
  title: 'Waltz',
  tracks: [
    { file: 'easy.mp3', name: 'Easy, played' },
    { file: 'full.mp3', name: 'Full, played' },
  ],
  music: [
    {
      file: 'easy.mxl',
      name: 'Easy version',
      transpose: -2,
      about: 'No big stretches',
      level: 'easy',
      recording: 'easy.mp3',
      checks: [
        { on: '2026-12-20', by: 'Ear', kind: 'person', result: 'open', note: 'Bar 9 is muddy' },
        { on: '2026-12-28', by: 'Notes', kind: 'program', result: 'passed', note: 'Bars add up' },
      ],
    },
    { file: 'full.mxl', name: 'Full version', recording: 'full.mp3' },
    { file: 'plain.mxl', name: 'Plain version' },
  ],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const theirs: Piece = {
  ...piece,
  music: piece.music.map((m) => (m.file === 'easy.mxl' ? { ...m, about: 'Their words' } : m)),
};

const card = (name: string) => {
  const found = screen
    .getAllByTestId('version-card')
    .find((item) => within(item).queryByText(name) !== null);
  if (!found) throw new Error(`no card for ${name}`);
  return within(found);
};

const press = async (button: HTMLElement) => {
  await act(async () => {
    fireEvent.click(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe('the version cards', () => {
  const onOpen = vi.fn();
  const onSaved = vi.fn();
  const show = () =>
    render(<VersionCards piece={piece} openFile="easy.mxl" onOpen={onOpen} onSaved={onSaved} />);

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    patchPiece.mockResolvedValue(piece);
    getPiece.mockResolvedValue(theirs);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    patchPiece.mockReset();
    getPiece.mockReset();
    onOpen.mockReset();
    onSaved.mockReset();
  });

  it('say what a version is like, how hard it is, its key change and its checks', () => {
    show();
    const easy = card('Easy version');
    expect(easy.getByTestId('version-level')).toHaveTextContent(strings.versions.levels.easy);
    expect(easy.getByTestId('version-about')).toHaveTextContent('No big stretches');
    expect(easy.getByText('−2')).toBeInTheDocument();
    expect(easy.getByTestId('version-checks-summary')).toHaveTextContent(
      strings.versions.checks(2, '28 Dec 2026'),
    );
    expect(easy.getByTestId('version-latest-note')).toHaveTextContent('Bars add up');
    const open = easy.getByTestId('version-open-check');
    expect(open).toHaveTextContent(strings.versions.stillOpen('Bar 9 is muddy'));
    expect(open.closest('details')).toBeNull();
    expect(easy.getAllByTestId('version-check')).toHaveLength(2);
  });

  it('leave a version without any of that as a plain line that still opens', async () => {
    show();
    const plain = card('Plain version');
    for (const id of ['version-level', 'version-about', 'version-checks', 'version-listen'])
      expect(plain.queryByTestId(id)).toBeNull();
    await press(plain.getByText('Plain version'));
    expect(onOpen).toHaveBeenCalledWith('plain.mxl');
  });

  it('save only what was changed in the form, with the text it started from', async () => {
    show();
    const easy = card('Easy version');
    await press(easy.getByTestId('version-edit'));
    fireEvent.change(easy.getByTestId('version-about-input'), {
      target: { value: 'For a first try ' },
    });
    await press(easy.getByTestId('version-save'));
    expect(patchPiece).toHaveBeenCalledExactlyOnceWith('waltz', {
      describeFile: {
        file: 'easy.mxl',
        about: 'For a first try',
        basedOn: [versionOf('No big stretches')],
      },
    });
    expect(onSaved).toHaveBeenCalledWith(piece);
    expect(easy.queryByTestId('version-form')).toBeNull();

    await press(easy.getByTestId('version-edit'));
    fireEvent.change(easy.getByTestId('version-level-input'), { target: { value: '' } });
    await press(easy.getByTestId('version-save'));
    expect(patchPiece).toHaveBeenLastCalledWith('waltz', {
      describeFile: { file: 'easy.mxl', level: null },
    });
  });

  it('ask which text to keep when it was changed elsewhere, and save nothing until told', async () => {
    patchPiece.mockRejectedValueOnce(new ChangedApiError('changed', { about: 'Their words' }));
    show();
    const easy = card('Easy version');
    await press(easy.getByTestId('version-edit'));
    fireEvent.change(easy.getByTestId('version-about-input'), { target: { value: 'My words' } });
    await press(easy.getByTestId('version-save'));
    expect(easy.getByTestId('changed-elsewhere-theirs')).toHaveTextContent('Their words');
    expect(easy.getByTestId('version-about-input')).toHaveValue('My words');
    expect(patchPiece).toHaveBeenCalledTimes(1);

    await press(easy.getByTestId('changed-elsewhere-mine'));
    expect(patchPiece).toHaveBeenLastCalledWith('waltz', {
      describeFile: { file: 'easy.mxl', about: 'My words', basedOn: [versionOf('Their words')] },
    });
    expect(onSaved).toHaveBeenLastCalledWith(piece);
  });

  it('show the other text when that is the one chosen', async () => {
    patchPiece.mockRejectedValueOnce(new ChangedApiError('changed', { about: 'Their words' }));
    const { rerender } = show();
    onSaved.mockImplementation((next: Piece) => {
      rerender(<VersionCards piece={next} openFile="easy.mxl" onOpen={onOpen} onSaved={onSaved} />);
    });
    const easy = card('Easy version');
    await press(easy.getByTestId('version-edit'));
    fireEvent.change(easy.getByTestId('version-about-input'), { target: { value: 'My words' } });
    await press(easy.getByTestId('version-save'));
    await press(easy.getByTestId('changed-elsewhere-take'));
    await press(easy.getByTestId('version-save'));
    expect(patchPiece).toHaveBeenCalledTimes(1);
    expect(easy.queryByTestId('version-form')).toBeNull();
    expect(easy.getByTestId('version-about')).toHaveTextContent('Their words');
  });

  it('keep what was typed and say so when a save fails', async () => {
    patchPiece.mockRejectedValueOnce(new Error('offline'));
    show();
    const plain = card('Plain version');
    await press(plain.getByTestId('version-edit'));
    fireEvent.change(plain.getByTestId('version-about-input'), { target: { value: 'Typed' } });
    await press(plain.getByTestId('version-save'));
    expect(plain.getByTestId('version-error')).toHaveTextContent(
      strings.versions.saveFailed('offline'),
    );
    expect(plain.getByTestId('version-about-input')).toHaveValue('Typed');
  });

  describe('with a recording', () => {
    let played: string[];
    let paused: string[];
    const phase = (name: string) => card(name).getByTestId('version-listen').dataset['phase'];

    beforeEach(() => {
      played = [];
      paused = [];
      const nameOf = (audio: HTMLMediaElement) => audio.getAttribute('src') ?? '';
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
        this: HTMLMediaElement,
      ) {
        played.push(nameOf(this));
        this.dispatchEvent(new Event('playing'));
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
        this: HTMLMediaElement,
      ) {
        paused.push(nameOf(this));
      });
    });

    it('play one at a time, and stop when something else asks or the page is left', async () => {
      const { unmount } = show();
      await press(card('Easy version').getByTestId('version-listen'));
      expect(played).toEqual(['/files/waltz/easy.mp3']);
      expect(phase('Easy version')).toBe('playing');

      await press(card('Full version').getByTestId('version-listen'));
      expect(paused).toContain('/files/waltz/easy.mp3');
      expect(phase('Easy version')).toBe('idle');
      expect(phase('Full version')).toBe('playing');

      act(() => {
        pauseRecording('the play-along started');
      });
      expect(phase('Full version')).toBe('idle');

      await press(card('Full version').getByTestId('version-listen'));
      paused = [];
      unmount();
      expect(paused).toContain('/files/waltz/full.mp3');
    });

    it('say so when the recording cannot be played', async () => {
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('no such file'));
      show();
      await press(card('Easy version').getByTestId('version-listen'));
      expect(card('Easy version').getByTestId('version-recording-failed')).toBeInTheDocument();
      expect(phase('Easy version')).toBe('failed');
    });
  });
});
