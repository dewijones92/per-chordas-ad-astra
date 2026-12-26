import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draws, KEEP_CANCELLED_PX, keepsWhenCancelled } from '../src/annotate/who-draws.ts';
import { PointerKeys } from '../src/music/pointer-keys.ts';
import {
  gripAt,
  middleOf,
  pinchedLookAhead,
  pinchedZoom,
  PinchPreview,
  scrollGripTo,
  spreadOf,
  underFingers,
} from '../src/score/pinch.ts';
import { tapZone, TapWatch, type TapEvent } from '../src/score/tap.ts';
import { MAX_ZOOM, MIN_ZOOM } from '../src/score/zoom.ts';
import { LONG_PRESS_MS, LongPress } from '../src/ui/long-press.ts';

function boxed(left: number, top: number, width: number, height: number): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  return el;
}

describe('who draws', () => {
  it('lets a mouse and a pen draw always, and a finger only while drawing is on', () => {
    expect(draws('mouse', false)).toBe(true);
    expect(draws('pen', false)).toBe(true);
    expect(draws('touch', false)).toBe(false);
    expect(draws('touch', true)).toBe(true);
  });

  it('keeps a real pen stroke the browser cut off, and never a finger one', () => {
    expect(keepsWhenCancelled('pen', KEEP_CANCELLED_PX)).toBe(true);
    expect(keepsWhenCancelled('pen', KEEP_CANCELLED_PX - 1)).toBe(false);
    expect(keepsWhenCancelled('touch', 500)).toBe(false);
  });
});

describe('a pinch', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'DOMRect',
      class {
        constructor(
          readonly left: number,
          readonly top: number,
          readonly width: number,
          readonly height: number,
        ) {}
        get right() {
          return this.left + this.width;
        }
        get bottom() {
          return this.top + this.height;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is measured by the middle of the fingers and how far apart they are', () => {
    expect(middleOf({ x: 0, y: 10 }, { x: 20, y: 30 })).toEqual({ x: 10, y: 20 });
    expect(spreadOf({ x: 0, y: 0 }, { x: 30, y: 40 })).toBe(50);
    expect(spreadOf({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(1);
  });

  it('zooms within the limits, and shows more seconds when the fingers close', () => {
    expect(pinchedZoom(1, 1.5)).toBeCloseTo(1.5);
    expect(pinchedZoom(1, 1000)).toBe(MAX_ZOOM);
    expect(pinchedZoom(1, 0.0001)).toBe(MIN_ZOOM);
    expect(pinchedLookAhead(4, 0.5)).toBeGreaterThan(pinchedLookAhead(4, 1));
    expect(pinchedLookAhead(4, 2)).toBeLessThan(pinchedLookAhead(4, 1));
  });

  it('keeps the grabbed point under the fingers while it grows and moves', () => {
    const corner = { x: 100, y: 50 };
    const grabbed = { x: 40, y: 20 };
    const middle = { x: 160, y: 90 };
    const by = underFingers(corner, grabbed, middle, 2);
    expect(corner.x + by.x + 2 * grabbed.x).toBe(middle.x);
    expect(corner.y + by.y + 2 * grabbed.y).toBe(middle.y);
  });

  it('shows the zoom on the page while it lasts and takes it off again', () => {
    const page = boxed(0, 0, 200, 300);
    const preview = new PinchPreview(document.createElement('div'), [page], { x: 100, y: 100 });
    preview.show({ x: 100, y: 100 }, 2);
    expect(page.style.transform).toBe('translate(-100px, -100px) scale(2)');
    preview.clear();
    expect(page.style.transform).toBe('');
  });

  it('scrolls so that the grabbed part of the page stays under the fingers', () => {
    const near = boxed(0, 0, 100, 100);
    const far = boxed(0, 500, 100, 100);
    const grip = gripAt([far, near], { x: 25, y: 50 });
    expect(grip).toEqual({ el: near, x: 0.25, y: 0.5 });
    if (!grip) return;
    near.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
    const view = document.createElement('div');
    scrollGripTo(view, grip, { x: 25, y: 50 });
    expect([view.scrollLeft, view.scrollTop]).toEqual([25, 50]);
    expect(gripAt([], { x: 0, y: 0 })).toBeNull();
  });
});

describe('a tap', () => {
  const at = (patch: Partial<TapEvent>): TapEvent => ({
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 50,
    clientY: 50,
    timeStamp: 0,
    ...patch,
  });

  it('turns back in the left quarter, on in the right quarter, and neither in the middle', () => {
    expect([10, 99, 100, 200, 300, 301].map((x) => tapZone(x, 400))).toEqual([
      'previous',
      'previous',
      'middle',
      'middle',
      'middle',
      'next',
    ]);
  });

  it('is short and still, and made by one finger', () => {
    const watch = new TapWatch();
    watch.press(at({}));
    expect(watch.release(at({ timeStamp: 120, clientX: 53 }))).toEqual({ x: 53, y: 50 });
    watch.press(at({}));
    expect(watch.release(at({ timeStamp: 900 }))).toBeNull();
    watch.press(at({}));
    expect(watch.release(at({ timeStamp: 100, clientY: 90 }))).toBeNull();
    watch.press(at({}));
    watch.press(at({ pointerId: 2, isPrimary: false }));
    expect(watch.release(at({ timeStamp: 100 }))).toBeNull();
    watch.press(at({ pointerType: 'mouse' }));
    expect(watch.release(at({ timeStamp: 100, pointerType: 'mouse' }))).toBeNull();
    watch.press(at({}));
    watch.drop();
    expect(watch.release(at({ timeStamp: 100 }))).toBeNull();
  });
});

describe('a long press', () => {
  const opened = vi.fn();
  let press: LongPress;
  const finger = { pointerType: 'touch', clientX: 10, clientY: 20 };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    opened.mockClear();
    press = new LongPress();
    press.opens(opened);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens the menu where the finger rests, once, and says so at the release', () => {
    press.press(finger);
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(opened).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(opened).toHaveBeenCalledExactlyOnceWith(10, 20);
    expect(press.opensMenu()).toBe(false);
    expect(press.release()).toBe(true);
    expect(press.release()).toBe(false);
  });

  it('opens nothing when the finger moves away or lets go early', () => {
    press.press(finger);
    press.move({ ...finger, clientX: 40 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    press.press(finger);
    expect(press.release()).toBe(false);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(opened).not.toHaveBeenCalled();
  });

  it('leaves the menu to the browser when that asks first, as Android does', () => {
    press.press(finger);
    expect(press.opensMenu()).toBe(true);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(opened).not.toHaveBeenCalled();
    expect(press.release()).toBe(true);
  });

  it('is not for a mouse, whose right button opens the menu', () => {
    press.press({ ...finger, pointerType: 'mouse' });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(opened).not.toHaveBeenCalled();
    expect(press.opensMenu()).toBe(true);
    expect(press.release()).toBe(false);
  });
});

describe('keys on the screen', () => {
  it('hold a chord, one key for each finger, and let each go with its finger', () => {
    const down = vi.fn();
    const up = vi.fn();
    const keys = new PointerKeys();
    keys.press(1, 60, down);
    keys.press(2, 64, down);
    keys.press(3, 64, down);
    expect(down.mock.calls).toEqual([[60], [64]]);
    keys.release(2, up);
    expect(up).not.toHaveBeenCalled();
    keys.release(3, up);
    expect(up.mock.calls).toEqual([[64]]);
    expect(keys.holds(1)).toBe(true);
    keys.slide(1, 60, down, up);
    keys.slide(1, 62, down, up);
    expect(up.mock.calls).toEqual([[64], [60]]);
    expect(down.mock.calls).toEqual([[60], [64], [62]]);
    keys.press(4, 67, down);
    keys.releaseAll(up);
    expect(up.mock.calls.slice(2)).toEqual([[62], [67]]);
    expect(keys.holds(4)).toBe(false);
  });
});
