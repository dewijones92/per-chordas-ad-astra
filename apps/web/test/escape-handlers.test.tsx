import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Piece } from '@pcaa/shared';
import { emptyAnnotations } from '@pcaa/shared';
import { PercentInput } from '../src/ui/PercentInput.tsx';
import { useTextEditing } from '../src/annotate/TextEditor.tsx';
import { defaultToolState } from '../src/annotate/tools.ts';
import { useDrawing } from '../src/annotate/use-drawing.ts';
import { SourceLine } from '../src/piece/SourceLine.tsx';

function TextEditorHarness() {
  const { start, editor } = useTextEditing(vi.fn(), defaultToolState());
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          start({ page: 1, x: 10, y: 20, item: null });
        }}
      >
        open
      </button>
      {editor(1, (x, y) => ({ left: x, top: y }), 1)}
    </div>
  );
}

function DrawingHarness() {
  const doc = {
    ...emptyAnnotations(),
    pages: {
      '1': [
        {
          kind: 'stamp' as const,
          id: 's1',
          colour: '#000',
          x: 10,
          y: 10,
          glyph: '1' as const,
          size: 15,
        },
      ],
    },
  };
  const { selected, setSelected } = useDrawing(
    'score',
    { past: [], present: doc, future: [], group: null },
    vi.fn(),
    true,
  );
  return (
    <button
      type="button"
      data-testid="select-item"
      data-selected={selected ?? ''}
      onClick={() => {
        setSelected('s1');
      }}
    >
      select
    </button>
  );
}

const samplePiece: Piece = {
  id: 'romanza' as Piece['id'],
  title: 'Romanza',
  artist: '',
  tags: [],
  notes: '',
  targetBpm: null,
  pinned: false,
  scores: [],
  tracks: [],
  music: [],
  bookmarks: [],
  createdAt: '2026-10-07T10:00:00.000Z',
  updatedAt: '2026-10-07T10:00:00.000Z',
};

describe('fullscreen-safe Escape handlers', () => {
  it('calls preventDefault on Escape in PercentInput', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { getByTestId } = render(
      <PercentInput
        value={0.5}
        min={0.05}
        max={2}
        step={0.005}
        label="Speed"
        testId="pct"
        onChange={vi.fn()}
      />,
    );
    const box = getByTestId('pct');
    fireEvent.change(box, { target: { value: '75' } });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      box.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  });

  it('calls preventDefault on Escape in TextEditor', () => {
    const { getByText, getByTestId, queryByTestId } = render(<TextEditorHarness />);
    fireEvent.click(getByText('open'));
    const editor = getByTestId('text-editor');
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      editor.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(queryByTestId('text-editor')).toBeNull();
  });

  it('calls preventDefault on Escape in SourceLine form', () => {
    const { getByTestId, queryByTestId } = render(
      <SourceLine piece={samplePiece} onSaved={vi.fn()} />,
    );
    fireEvent.click(getByTestId('piece-source-add'));
    const form = getByTestId('source-form');
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      form.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(queryByTestId('source-form')).toBeNull();
  });

  it('calls preventDefault on Escape in useDrawing when a mark is selected', () => {
    const { getByTestId } = render(<DrawingHarness />);
    const btn = getByTestId('select-item');
    fireEvent.click(btn);
    expect(btn.getAttribute('data-selected')).toBe('s1');
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(btn.getAttribute('data-selected')).toBe('');
  });
});
