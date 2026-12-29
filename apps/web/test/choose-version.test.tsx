import { makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import { Piece } from '@pcaa/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { ChooseVersion } from '../src/piece/ChooseVersion.tsx';
import { strings } from '../src/strings.ts';

const readFile = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: { readFile },
}));

const waltzIn = (fifths: number) =>
  new TextEncoder().encode(makeMusicXml({ ...PIANO_WALTZ, fifths }));

const piece = Piece.parse({
  id: 'waltz',
  title: 'Waltz',
  originalKey: { fifths: 3, minor: false },
  scores: [{ file: 'waltz.pdf', name: 'Printed waltz' }],
  music: [
    { file: 'easy.mxl', name: 'Easy version', level: 'easy' },
    { file: 'full.mxl', name: 'Full version', level: 'hard' },
  ],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const steps = () => ({
  onOpen: vi.fn(),
  onOpenScore: vi.fn(),
  onCarryOn: vi.fn(),
  onTranspose: vi.fn(),
  onSaved: vi.fn(),
});

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  readFile.mockImplementation((_id: string, file: string) =>
    Promise.resolve(waltzIn(file === 'easy.mxl' ? 0 : 3)),
  );
});

it('asks which one, offers every version and the printed score, and says how the sound is made', () => {
  const on = steps();
  render(<ChooseVersion piece={piece} lastOpened={null} {...on} />);
  expect(screen.getByRole('heading', { name: strings.versions.choose })).toBeInTheDocument();
  expect(screen.getAllByTestId('version-listen')).toHaveLength(2);
  expect(screen.queryByTestId('carry-on')).toBeNull();
  const [, full] = screen.getAllByTestId('version-open');
  if (full) fireEvent.click(full);
  expect(on.onOpen).toHaveBeenCalledExactlyOnceWith('full.mxl');
  fireEvent.click(screen.getByTestId('score-open'));
  expect(on.onOpenScore).toHaveBeenCalledExactlyOnceWith('waltz.pdf');
  expect(screen.getByTestId('version-how')).toHaveTextContent(strings.versions.how.list);
});

it('offers to carry on with the last one', () => {
  const on = steps();
  render(<ChooseVersion piece={piece} lastOpened="Easy version" {...on} />);
  const carryOn = screen.getByTestId('carry-on');
  expect(carryOn).toHaveTextContent(strings.versions.carryOn('Easy version'));
  fireEvent.click(carryOn);
  expect(on.onCarryOn).toHaveBeenCalledTimes(1);
});

it('says every key in words, and moves all the versions in one go', async () => {
  const on = steps();
  render(<ChooseVersion piece={piece} lastOpened={null} {...on} />);
  await waitFor(() => {
    expect(screen.getAllByTestId('key-line').map((line) => line.textContent)).toEqual([
      strings.musicKeys.moved('C major', 'A major', 3),
      strings.musicKeys.original('A major'),
    ]);
  });
  const choice = (name: string) =>
    screen.getByTestId('key-switch').querySelector(`[data-key-choice="${name}"]`);
  expect(choice('learning')).toHaveAttribute('aria-pressed', 'false');
  const press = (name: string) => {
    const button = choice(name);
    if (button) fireEvent.click(button);
  };
  press('learning');
  press('original');
  expect(on.onTranspose.mock.calls).toEqual([
    [
      [
        { file: 'easy.mxl', transpose: 0 },
        { file: 'full.mxl', transpose: 3 },
      ],
    ],
    [
      [
        { file: 'easy.mxl', transpose: -3 },
        { file: 'full.mxl', transpose: 0 },
      ],
    ],
  ]);
});
