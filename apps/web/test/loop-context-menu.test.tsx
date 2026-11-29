import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopContextMenu } from '../src/music/LoopContextMenu.tsx';
import { strings } from '../src/strings.ts';

describe('LoopContextMenu', () => {
  it('shows loop actions conditionally and runs callbacks before closing', () => {
    const onLoopFrom = vi.fn();
    const onLoopTo = vi.fn();
    const onSaveHardBit = vi.fn();
    const onClearLoop = vi.fn();
    const onClose = vi.fn();

    const { getByTestId, queryByTestId, rerender } = render(
      <LoopContextMenu
        x={40}
        y={50}
        hasLoop={false}
        canSaveHardBit={false}
        onLoopFrom={onLoopFrom}
        onLoopTo={onLoopTo}
        onSaveHardBit={onSaveHardBit}
        onClearLoop={onClearLoop}
        onClose={onClose}
      />,
    );
    expect(getByTestId('loop-menu-from').textContent).toBe(strings.playAlong.loopFromHere);
    expect(getByTestId('loop-menu-to').textContent).toBe(strings.playAlong.loopToHere);
    expect(queryByTestId('loop-menu-save-bit')).toBeNull();
    expect(queryByTestId('loop-menu-clear')).toBeNull();

    fireEvent.click(getByTestId('loop-menu-from'));
    expect(onLoopFrom).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();

    rerender(
      <LoopContextMenu
        x={40}
        y={50}
        hasLoop
        canSaveHardBit
        onLoopFrom={onLoopFrom}
        onLoopTo={onLoopTo}
        onSaveHardBit={onSaveHardBit}
        onClearLoop={onClearLoop}
        onClose={onClose}
      />,
    );
    expect(getByTestId('loop-menu-save-bit').textContent).toBe(strings.playAlong.saveAsHardBit);
    expect(getByTestId('loop-menu-clear').textContent).toBe(strings.playAlong.clearLoop);

    fireEvent.click(getByTestId('loop-menu-save-bit'));
    expect(onSaveHardBit).toHaveBeenCalledOnce();
    fireEvent.click(getByTestId('loop-menu-clear'));
    expect(onClearLoop).toHaveBeenCalledOnce();
  });

  it('dismisses on Escape (preventDefault), Enter outside, outside click, and scroll', () => {
    const onClose = vi.fn();
    render(
      <LoopContextMenu
        x={40}
        y={50}
        hasLoop
        canSaveHardBit
        onLoopFrom={vi.fn()}
        onLoopTo={vi.fn()}
        onSaveHardBit={vi.fn()}
        onClearLoop={vi.fn()}
        onClose={onClose}
      />,
    );

    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      document.dispatchEvent(esc);
    });
    expect(esc.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);

    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => {
      document.body.dispatchEvent(enter);
    });
    expect(enter.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(2);

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(3);

    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(onClose).toHaveBeenCalledTimes(4);
  });
});
