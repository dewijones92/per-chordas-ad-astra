import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HandMoveBar } from '../src/music/HandMoveBar.tsx';
import type { PickedHands } from '../src/music/hand-moves.ts';
import { strings, tips } from '../src/strings.ts';

const single: PickedHands = {
  key: 's0m0t0p60',
  side: 'right',
  other: 'left',
  overridden: false,
  chord: ['s0m0t0p60'],
  chordOverridden: [],
};

const chord: PickedHands = {
  key: 's0m0t0p60',
  side: 'left',
  other: 'right',
  overridden: true,
  chord: ['s0m0t0p48', 's0m0t0p60', 's0m0t0p64'],
  chordOverridden: ['s0m0t0p60'],
};

function mount(picked: PickedHands, over: Partial<Parameters<typeof HandMoveBar>[0]> = {}) {
  const onMove = vi.fn();
  render(<HandMoveBar picked={picked} status={null} ready onMove={onMove} {...over} />);
  return onMove;
}

describe('🔁 Other hand', () => {
  it('names the hand the picked note is in now', () => {
    mount(single);
    expect(screen.getByTestId('hand-current')).toHaveTextContent(strings.playAlong.handNames.right);
  });

  it('offers only Other hand for a lone note that has not been moved', () => {
    mount(single);
    expect(screen.getByTestId('hand-other-note')).toHaveTextContent(strings.playAlong.otherHand);
    expect(screen.getByTestId('hand-other-note')).toHaveAttribute(
      'title',
      tips.playAlong.otherHand,
    );
    expect(screen.queryByTestId('hand-other-chord')).toBeNull();
    expect(screen.queryByTestId('hand-auto-note')).toBeNull();
    expect(screen.queryByTestId('hand-auto-chord')).toBeNull();
  });

  it('sends the note, or the chord, to the other hand', () => {
    const onMove = mount(chord);
    fireEvent.click(screen.getByTestId('hand-other-note'));
    expect(onMove).toHaveBeenLastCalledWith('other', 'note');
    expect(screen.getByTestId('hand-other-chord')).toHaveTextContent(
      strings.playAlong.otherHandChord,
    );
    fireEvent.click(screen.getByTestId('hand-other-chord'));
    expect(onMove).toHaveBeenLastCalledWith('other', 'chord');
  });

  it('offers Auto hand on a note that was moved, and Auto chord when a chord note was', () => {
    const onMove = mount(chord);
    expect(screen.getByTestId('hand-auto-note')).toHaveTextContent(strings.playAlong.autoHand);
    fireEvent.click(screen.getByTestId('hand-auto-note'));
    expect(onMove).toHaveBeenLastCalledWith('auto', 'note');
    expect(screen.getByTestId('hand-auto-chord')).toHaveTextContent(
      strings.playAlong.autoHandChord,
    );
    fireEvent.click(screen.getByTestId('hand-auto-chord'));
    expect(onMove).toHaveBeenLastCalledWith('auto', 'chord');
  });

  it('offers no Auto chord while no note of the chord has been moved', () => {
    mount({ ...chord, overridden: false, chordOverridden: [] });
    expect(screen.queryByTestId('hand-auto-note')).toBeNull();
    expect(screen.queryByTestId('hand-auto-chord')).toBeNull();
  });

  it('cannot be pressed before the saved hands have loaded', () => {
    const onMove = mount(chord, { ready: false });
    expect(screen.getByTestId('hand-other-note')).toBeDisabled();
    expect(screen.getByTestId('hand-other-chord')).toBeDisabled();
    fireEvent.click(screen.getByTestId('hand-other-note'));
    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('⏳ ✅ ❌ the save of a hand', () => {
  it('shows nothing when no save has been made', () => {
    mount(single);
    expect(screen.queryByTestId('hand-save-status')).toBeNull();
  });

  it('says it is saving, then that it is saved', () => {
    const { rerender } = render(
      <HandMoveBar picked={single} status={{ kind: 'saving' }} ready onMove={vi.fn()} />,
    );
    expect(screen.getByTestId('hand-save-status')).toHaveTextContent(strings.playAlong.handSaving);
    rerender(<HandMoveBar picked={single} status={{ kind: 'saved' }} ready onMove={vi.fn()} />);
    expect(screen.getByTestId('hand-save-status')).toHaveTextContent(strings.playAlong.handSaved);
  });

  it('says why a save failed', () => {
    mount(single, { status: { kind: 'failed', why: 'disk full' } });
    expect(screen.getByTestId('hand-save-status')).toHaveTextContent(
      strings.playAlong.handSaveFailed('disk full'),
    );
  });
});
