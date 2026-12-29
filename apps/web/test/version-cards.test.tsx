import { makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import { Piece, versionOf } from '@pcaa/shared';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { ChangedApiError } from '../src/api/errors.ts';
import { installFakeAudio, ONE_KEY_PIANO, servePiano } from './fake-audio.ts';

const patchPiece = vi.hoisted(() => vi.fn());
const getPiece = vi.hoisted(() => vi.fn());
const readFile = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    patchPiece,
    getPiece,
    readFile,
  },
}));

import { stopListening, whenListeningStarts } from '../src/music/one-at-a-time.ts';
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
    { file: 'full.mxl', name: 'Full version', performance: 'full.performance.json' },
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
    readFile.mockRejectedValue(new Error('no such file'));
    patchPiece.mockResolvedValue(piece);
    getPiece.mockResolvedValue(theirs);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    patchPiece.mockReset();
    getPiece.mockReset();
    readFile.mockReset();
    onOpen.mockReset();
    onSaved.mockReset();
  });

  it('say what a version is like, how hard it is, its key change and its checks', () => {
    show();
    const easy = card('Easy version');
    expect(easy.getByTestId('version-level')).toHaveTextContent(strings.versions.levels.easy);
    expect(easy.getByTestId('version-about')).toHaveTextContent('No big stretches');
    expect(easy.getByTestId('key-line-fingers')).toHaveTextContent(strings.musicKeys.fingers);
    expect(easy.getByTestId('version-checks-summary')).toHaveTextContent(
      strings.versions.checks(2, '28 Dec 2026'),
    );
    const open = easy.getByTestId('version-open-check');
    expect(open).toHaveTextContent(strings.versions.stillOpen('Bar 9 is muddy'));
    expect(open.closest('details')).toBeNull();
    expect(easy.getAllByTestId('version-check')).toHaveLength(2);
  });

  it('leave a version without any of that plain, and it still opens and plays', async () => {
    show();
    const plain = card('Plain version');
    for (const id of ['version-level', 'version-about', 'version-checks'])
      expect(plain.queryByTestId(id)).toBeNull();
    expect(plain.getByTestId('version-listen')).toHaveTextContent(strings.versions.listen);
    await press(plain.getByText('Plain version'));
    await press(plain.getByTestId('version-open'));
    expect(onOpen.mock.calls).toEqual([['plain.mxl'], ['plain.mxl']]);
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

  describe('and their Listen button', () => {
    const listen = (name: string) => card(name).getByTestId('version-listen');
    const phase = (name: string) => listen(name).dataset['phase'];
    const plays = (name: string) => card(name).getByTestId('version-plays');
    const score = new TextEncoder().encode(makeMusicXml(PIANO_WALTZ));
    const performance = new TextEncoder().encode(
      JSON.stringify({
        format: 'pcaa-performance',
        version: 1,
        title: 'Waltz',
        origin: 'original',
        piano: 'salamander-v3',
        seconds: 65,
        room: 0.2,
        level: 1,
        limiter: [],
        columns: ['start', 'end', 'pitch', 'velocity'],
        notes: [[1, 62.5, 60, 80]],
      }),
    );
    const isPhase = (name: string, wanted: string) =>
      waitFor(() => {
        expect(phase(name)).toBe(wanted);
      });

    beforeEach(() => {
      installFakeAudio(1);
      readFile.mockImplementation((_id: string, file: string) =>
        Promise.resolve(file.endsWith('.json') ? performance : score),
      );
    });
    afterEach(() => {
      stopListening('the test is over');
      vi.unstubAllGlobals();
    });

    it('say what will be heard, and fall back to the score when the performance is unusable', async () => {
      const { unmount } = show();
      await waitFor(() => {
        expect(plays('Full version')).toHaveTextContent(strings.versions.plays.original);
      });
      expect(plays('Easy version')).toHaveTextContent(strings.versions.plays.score);
      unmount();
      readFile.mockResolvedValue(new TextEncoder().encode('{"notes":[]}'));
      show();
      await waitFor(() => {
        expect(plays('Full version')).toHaveTextContent(strings.versions.plays.score);
      });
    });

    it('say so when the piano cannot be fetched, and play when asked again', async () => {
      show();
      await press(listen('Easy version'));
      await isPhase('Easy version', 'failed');
      expect(card('Easy version').getByTestId('version-listen-failed')).toBeInTheDocument();

      servePiano(ONE_KEY_PIANO);
      await press(listen('Easy version'));
      await isPhase('Easy version', 'playing');
      expect(card('Easy version').queryByTestId('version-listen-failed')).toBeNull();
    });

    it('play one at a time, and stop when something else asks or the page is left', async () => {
      servePiano(ONE_KEY_PIANO);
      const others = vi.fn();
      const forget = whenListeningStarts(others);
      const { unmount } = show();
      await press(listen('Full version'));
      await isPhase('Full version', 'playing');
      expect(others).toHaveBeenCalledTimes(1);
      expect(card('Full version').getByTestId('version-time')).toHaveTextContent('1:05');

      await press(listen('Easy version'));
      expect(phase('Full version')).toBe('idle');
      await isPhase('Easy version', 'playing');

      act(() => {
        stopListening('the play-along started');
      });
      expect(phase('Easy version')).toBe('idle');

      await press(listen('Easy version'));
      await isPhase('Easy version', 'playing');
      unmount();
      vi.mocked(console.info).mockClear();
      stopListening('nothing is left to stop');
      expect(console.info).not.toHaveBeenCalled();
      forget();
    });
  });
});
