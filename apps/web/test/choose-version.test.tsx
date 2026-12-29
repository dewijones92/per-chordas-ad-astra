import { Piece } from '@pcaa/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ChooseVersion } from '../src/piece/ChooseVersion.tsx';
import { strings } from '../src/strings.ts';

const piece = Piece.parse({
  id: 'waltz',
  title: 'Waltz',
  scores: [{ file: 'waltz.pdf', name: 'Printed waltz' }],
  music: [
    { file: 'easy.mxl', name: 'Easy version', level: 'easy' },
    { file: 'full.mxl', name: 'Full version', level: 'hard' },
  ],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

it('offers every version and the printed score, and says how the sound is made', () => {
  const onOpen = vi.fn();
  const onOpenScore = vi.fn();
  render(
    <ChooseVersion piece={piece} onOpen={onOpen} onOpenScore={onOpenScore} onSaved={vi.fn()} />,
  );
  expect(screen.getByRole('heading', { name: strings.versions.choose })).toBeInTheDocument();
  expect(screen.getAllByTestId('version-listen')).toHaveLength(2);
  const [, full] = screen.getAllByTestId('version-open');
  if (full) fireEvent.click(full);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith('full.mxl');
  fireEvent.click(screen.getByTestId('score-open'));
  expect(onOpenScore).toHaveBeenCalledExactlyOnceWith('waltz.pdf');
  expect(screen.getByTestId('version-how')).toHaveTextContent(strings.versions.how.list);
});
