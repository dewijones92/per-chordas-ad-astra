import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnotationLayer } from '../src/annotate/AnnotationLayer.tsx';
import type { HistoryAction } from '../src/annotate/history.ts';
import { defaultToolState, type ToolState } from '../src/annotate/tools.ts';
import { usePinch } from '../src/score/use-pinch.ts';

interface At {
  x: number;
  y: number;
  id?: number;
  type?: string;
  primary?: boolean;
}

const init = ({ x, y, id = 1, type = 'touch', primary = true }: At) => ({
  clientX: x,
  clientY: y,
  pointerId: id,
  pointerType: type,
  isPrimary: primary,
  button: 0,
});

class FakePoint {
  constructor(
    readonly x: number,
    readonly y: number,
  ) {}
  matrixTransform() {
    return this;
  }
}

const matrix: { inverse: () => unknown } = { inverse: () => matrix };

describe('drawing by touch', () => {
  const dispatch = vi.fn<(action: HistoryAction) => void>();
  const kinds = () => dispatch.mock.calls.map(([action]) => action.type);

  function layer(fingerDraws: boolean, tools: ToolState = defaultToolState(), page = 1) {
    const { getByTestId } = render(
      <AnnotationLayer
        page={page}
        width={600}
        height={800}
        scale={1}
        items={[]}
        tools={tools}
        dispatch={dispatch}
        selected={null}
        onSelect={vi.fn()}
        onEditText={vi.fn()}
        fingerDraws={fingerDraws}
      />,
    );
    const el = getByTestId(`annotation-layer-${String(page)}`);
    Object.assign(el, { setPointerCapture: vi.fn(), getScreenCTM: () => matrix });
    return {
      el,
      down: (at: At) => fireEvent.pointerDown(el, init(at)),
      move: (at: At) => fireEvent.pointerMove(el, init(at)),
      up: (at: At) => fireEvent.pointerUp(el, init(at)),
      cancel: (at: At) => fireEvent.pointerCancel(el, init(at)),
    };
  }

  beforeEach(() => {
    dispatch.mockClear();
    vi.stubGlobal('DOMPoint', FakePoint);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('leaves a finger to scroll the page while drawing is off', () => {
    const { el, down, move, up } = layer(false);
    expect(el.style.touchAction).toBe('pan-x pan-y');
    down({ x: 10, y: 10 });
    move({ x: 10, y: 200 });
    up({ x: 10, y: 200 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('saves the stroke of a finger while drawing is on', () => {
    const { el, down, move, up } = layer(true);
    expect(el.style.touchAction).toBe('none');
    down({ x: 10, y: 10 });
    move({ x: 60, y: 60 });
    up({ x: 60, y: 60 });
    expect(kinds()).toEqual(['add']);
  });

  it('draws with a pen even while drawing is off, and keeps the page from scrolling under it', () => {
    const { el, down, move, up } = layer(false);
    const touchstart = () => {
      const event = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.assign(event, { changedTouches: [] });
      act(() => {
        el.dispatchEvent(event);
      });
      return event.defaultPrevented;
    };
    down({ x: 10, y: 10 });
    expect(touchstart()).toBe(false);
    down({ x: 10, y: 10, type: 'pen' });
    expect(touchstart()).toBe(true);
    move({ x: 60, y: 60, type: 'pen' });
    up({ x: 60, y: 60, type: 'pen' });
    expect(kinds()).toEqual(['add']);
  });

  it('drops the stroke when a second finger lands, so a pinch leaves no mark', () => {
    const { down, move, up } = layer(true);
    down({ x: 10, y: 10 });
    move({ x: 60, y: 60 });
    down({ x: 200, y: 200, id: 2, primary: false });
    move({ x: 80, y: 80 });
    move({ x: 260, y: 260, id: 2, primary: false });
    up({ x: 80, y: 80 });
    up({ x: 260, y: 260, id: 2, primary: false });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('takes back a stamp when the finger turns out to be the first of two', () => {
    const { down } = layer(true, { ...defaultToolState(), tool: 'stamp' });
    down({ x: 10, y: 10 });
    down({ x: 200, y: 200, id: 2, primary: false });
    expect(kinds()).toEqual(['add', 'cancel-group']);
  });

  it('drops what a finger drew when the browser takes it, and keeps what a pen drew', () => {
    const { down, move, cancel } = layer(true);
    down({ x: 10, y: 10 });
    move({ x: 90, y: 90 });
    cancel({ x: 90, y: 90 });
    expect(dispatch).not.toHaveBeenCalled();
    down({ x: 10, y: 10, type: 'pen' });
    cancel({ x: 11, y: 11, type: 'pen' });
    expect(dispatch).not.toHaveBeenCalled();
    down({ x: 10, y: 10, type: 'pen' });
    move({ x: 90, y: 90, type: 'pen' });
    cancel({ x: 90, y: 90, type: 'pen' });
    expect(kinds()).toEqual(['add']);
  });

  it('gives the page to a pen when a palm landed first, and leaves nothing of the palm', () => {
    const { down, move, up } = layer(true);
    down({ x: 300, y: 300, id: 6 });
    move({ x: 340, y: 340, id: 6 });
    down({ x: 10, y: 10, id: 5, type: 'pen' });
    move({ x: 60, y: 60, id: 5, type: 'pen' });
    move({ x: 360, y: 360, id: 6 });
    up({ x: 360, y: 360, id: 6 });
    up({ x: 60, y: 60, id: 5, type: 'pen' });
    expect(kinds()).toEqual(['add']);
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
      item: {
        points: [
          [10, 10, 0.5],
          [60, 60, 0.5],
        ],
      },
    });
  });

  it('leaves no mark of a palm on another page or bar than the pen, whichever lands first', () => {
    const palm = layer(true);
    const pen = layer(true, defaultToolState(), 2);
    palm.down({ x: 300, y: 300, id: 6 });
    palm.move({ x: 340, y: 340, id: 6 });
    pen.down({ x: 10, y: 10, id: 5, type: 'pen' });
    palm.up({ x: 340, y: 340, id: 6 });
    palm.down({ x: 300, y: 300, id: 7 });
    palm.move({ x: 340, y: 340, id: 7 });
    palm.up({ x: 340, y: 340, id: 7 });
    pen.move({ x: 60, y: 60, id: 5, type: 'pen' });
    pen.up({ x: 60, y: 60, id: 5, type: 'pen' });
    expect(dispatch.mock.calls.map(([action]) => action)).toMatchObject([{ type: 'add', page: 2 }]);
  });

  it('is not taken for a pinch when a palm rests beside the pen', () => {
    const page = document.createElement('div');
    document.body.append(page);
    const begin = vi.fn(() => true);
    const { unmount } = renderHook(() => {
      usePinch(page, 'test', { begin, move: vi.fn(), end: vi.fn() });
    });
    const twoTouches = () => {
      const event = new Event('touchstart', { bubbles: true, cancelable: true });
      const touches = [100, 200].map((at) => ({ clientX: at, clientY: at, target: page }));
      page.dispatchEvent(Object.assign(event, { touches }));
    };
    fireEvent.pointerDown(page, init({ x: 100, y: 100, type: 'pen' }));
    twoTouches();
    expect(begin).not.toHaveBeenCalled();
    fireEvent.pointerUp(page, init({ x: 100, y: 100, type: 'pen' }));
    twoTouches();
    expect(begin).toHaveBeenCalledTimes(1);
    unmount();
    page.remove();
  });

  it('is not stopped by a palm on the page, and draws again after a lost release', () => {
    const { down, move, up } = layer(true);
    down({ x: 10, y: 10, id: 5, type: 'pen' });
    down({ x: 300, y: 300, id: 6 });
    move({ x: 60, y: 60, id: 5, type: 'pen' });
    up({ x: 60, y: 60, id: 5, type: 'pen' });
    expect(kinds()).toEqual(['add']);
    down({ x: 10, y: 10, id: 7 });
    down({ x: 20, y: 20, id: 8 });
    move({ x: 90, y: 90, id: 8 });
    up({ x: 90, y: 90, id: 8 });
    expect(kinds()).toEqual(['add', 'add']);
  });
});
