import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../src/strings.ts';
import {
  DistractionFreeButton,
  DistractionFreeNotice,
  DistractionFreeNotices,
  useDistractionFreeKeys,
} from '../src/ui/DistractionFree.tsx';
import {
  browserFullScreen,
  DistractionFree,
  distractionFree,
  LIFT_MS,
  REST_MS,
} from '../src/ui/distraction-free.ts';

class FakeScreen {
  full = false;
  refuse = false;
  private settle: (() => void) | null = null;

  readonly active = () => this.full;
  readonly enter = (): Promise<void> =>
    new Promise((resolve, reject) => {
      if (this.refuse) {
        reject(new TypeError('refused'));
        return;
      }
      this.settle = () => {
        this.set(true);
        resolve();
      };
    });
  readonly exit = vi.fn((): Promise<void> => {
    this.set(false);
    return Promise.resolve();
  });

  async grant(): Promise<void> {
    this.settle?.();
    await Promise.resolve();
    await Promise.resolve();
  }

  set(full: boolean): void {
    this.full = full;
    document.dispatchEvent(new Event('fullscreenchange'));
  }
}

const isOn = () => document.body.classList.contains('distraction-free');
const shown = () => document.body.classList.contains('distraction-free-awake');

function pointer(
  type: string,
  target: Element,
  x: number,
  y: number,
  buttons = 0,
  pointerType = 'mouse',
  pointerId = 1,
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      buttons,
      pointerType,
      pointerId,
    }),
  );
}

function html(markup: string): void {
  document.body.innerHTML = markup;
}

const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`no #${id}`);
  return el;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  distractionFree.leave('test over');
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the controls in distraction-free mode', () => {
  let screenStub: FakeScreen;
  let mode: DistractionFree;

  beforeEach(() => {
    screenStub = new FakeScreen();
    mode = new DistractionFree(screenStub);
    html(`
      <div class="distraction-free-part">
        <button id="play">play</button><input id="speed" type="number" />
      </div>
      <svg class="annotation-layer" id="page"></svg>
      <div id="notes"></div>`);
    mode.enter('test');
    pointer('pointermove', byId('notes'), 300, 300);
  });

  afterEach(() => {
    mode.leave('test over');
  });

  const rest = () => {
    vi.advanceTimersByTime(REST_MS);
  };

  it('show at first, hide when the mouse rests and come back when it moves', () => {
    expect(isOn()).toBe(true);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(REST_MS - 1);
    expect(shown()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe(false);
    pointer('pointermove', byId('notes'), 320, 300);
    expect(shown()).toBe(true);
    rest();
    expect(shown()).toBe(false);
  });

  it('ignore a mouse that only shakes on the desk', () => {
    rest();
    for (const x of [301, 302, 299, 303, 300]) pointer('pointermove', byId('notes'), x, 300);
    expect(shown()).toBe(false);
  });

  it('do not jump under a mouse that clicks the notes, but do come back for a touch', () => {
    rest();
    pointer('pointerdown', byId('notes'), 300, 300, 1);
    expect(shown()).toBe(false);
    pointer('pointerdown', byId('notes'), 300, 300, 1, 'touch');
    expect(shown()).toBe(true);
  });

  it('stay while the pointer is over them, but not after a tap with a finger', () => {
    vi.spyOn(document, 'querySelector').mockImplementation((selector: string) =>
      selector.endsWith(':hover') ? byId('play') : document.querySelectorAll(selector).item(0),
    );
    rest();
    expect(shown()).toBe(false);
    pointer('pointermove', byId('play'), 400, 20);
    rest();
    rest();
    expect(shown()).toBe(true);
    pointer('pointerdown', byId('play'), 400, 20, 1, 'touch');
    rest();
    expect(shown()).toBe(false);
  });

  it('come back on Tab and stay while the keyboard is in them', () => {
    rest();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(shown()).toBe(true);
    byId('play').focus();
    rest();
    rest();
    expect(shown()).toBe(true);
    byId('play').blur();
    rest();
    expect(shown()).toBe(false);
  });

  it('let go of a button that was only clicked, so focus is never on something hidden', () => {
    pointer('pointerdown', byId('play'), 400, 20);
    byId('play').focus();
    rest();
    expect(shown()).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it('stay while a box in them is being typed in, even one that was clicked', () => {
    pointer('pointerdown', byId('speed'), 400, 20);
    byId('speed').focus();
    rest();
    rest();
    expect(shown()).toBe(true);
  });

  it('stay while a menu or dialog is open', () => {
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    rest();
    expect(shown()).toBe(true);
    menu.remove();
    rest();
    expect(shown()).toBe(false);
  });

  it('come back when a finger taps the page, and only after its stroke when that finger draws', () => {
    const page = byId('page');
    rest();
    pointer('pointerdown', page, 300, 300, 1, 'touch');
    expect(shown()).toBe(false);
    mode.tapped();
    expect(shown()).toBe(true);
    page.setAttribute('data-finger-draws', 'true');
    pointer('pointerdown', page, 300, 300, 1, 'touch');
    expect(shown()).toBe(false);
    pointer('pointerup', page, 340, 300, 0, 'touch');
    expect(shown()).toBe(false);
    pointer('pointerdown', page, 350, 300, 1, 'touch');
    vi.advanceTimersByTime(LIFT_MS);
    expect(shown()).toBe(false);
    pointer('pointerup', page, 380, 300, 0, 'touch');
    vi.advanceTimersByTime(LIFT_MS);
    expect(shown()).toBe(true);
  });

  it('stay away while a pen draws, whatever the palm beside it does', () => {
    const page = byId('page');
    page.setAttribute('data-finger-draws', 'true');
    pointer('pointerdown', page, 500, 500, 1, 'touch', 7);
    pointer('pointerdown', page, 300, 300, 1, 'pen', 8);
    pointer('pointerup', page, 500, 500, 0, 'touch', 7);
    vi.advanceTimersByTime(LIFT_MS);
    expect(shown()).toBe(false);
    pointer('pointerdown', page, 500, 500, 1, 'touch', 9);
    pointer('pointerup', page, 500, 500, 0, 'touch', 9);
    vi.advanceTimersByTime(LIFT_MS);
    expect(shown()).toBe(false);
  });

  it('go at once when a stroke starts, and stay away until the pointer leaves the page or nears an edge', () => {
    pointer('pointermove', byId('page'), 400, 400);
    pointer('pointerdown', byId('page'), 400, 400, 1);
    expect(shown()).toBe(false);
    pointer('pointermove', byId('page'), 500, 400, 1);
    pointer('pointermove', byId('page'), 400, 450);
    expect(shown()).toBe(false);
    pointer('pointermove', byId('page'), 400, 10);
    expect(shown()).toBe(true);
    pointer('pointerdown', byId('page'), 400, 400, 1);
    expect(shown()).toBe(false);
    pointer('pointermove', byId('notes'), 600, 400);
    expect(shown()).toBe(true);
  });
});

describe('distraction-free mode and the browser full screen', () => {
  let screenStub: FakeScreen;
  let mode: DistractionFree;

  beforeEach(() => {
    screenStub = new FakeScreen();
    mode = new DistractionFree(screenStub);
  });

  afterEach(() => {
    mode.leave('test over');
  });

  it('ends when the browser leaves full screen by its own key', async () => {
    mode.enter('test');
    await screenStub.grant();
    expect(isOn()).toBe(true);
    screenStub.set(false);
    expect(isOn()).toBe(false);
    expect(mode.getState().on).toBe(false);
    expect(screenStub.exit).not.toHaveBeenCalled();
  });

  it('closes full screen when it is left in the app', async () => {
    mode.enter('test');
    await screenStub.grant();
    mode.leave('test');
    expect(screenStub.full).toBe(false);
    expect(isOn()).toBe(false);
  });

  it('works in the window when full screen is refused', async () => {
    screenStub.refuse = true;
    mode.enter('test');
    await Promise.resolve();
    await Promise.resolve();
    expect(isOn()).toBe(true);
    mode.leave('test');
    expect(isOn()).toBe(false);
    expect(screenStub.exit).not.toHaveBeenCalled();
  });

  it('closes a full screen that is granted after the mode was left', async () => {
    mode.enter('test');
    mode.leave('test');
    await screenStub.grant();
    expect(screenStub.exit).toHaveBeenCalledTimes(1);
    expect(screenStub.full).toBe(false);
  });

  it('says the browser refused when it has no full screen at all', async () => {
    await expect(browserFullScreen.enter()).rejects.toThrow();
    expect(browserFullScreen.active()).toBe(false);
  });
});

describe('the distraction-free button, keys and notices', () => {
  function Harness({ onEscape }: { onEscape?: (e: KeyboardEvent) => void }) {
    useDistractionFreeKeys();
    useEffect(() => {
      if (!onEscape) return;
      window.addEventListener('keydown', onEscape);
      return () => {
        window.removeEventListener('keydown', onEscape);
      };
    }, [onEscape]);
    return (
      <div>
        <DistractionFreeButton />
        <DistractionFreeNotices />
        <DistractionFreeNotice testId="note">{strings.recording.starting}</DistractionFreeNotice>
        <input type="text" data-testid="box" />
      </div>
    );
  }

  const press = (key: string, target: Element = document.body) => {
    act(() => {
      fireEvent.keyDown(target, { key });
    });
  };

  it('turn it on and off by button and by backslash, and Esc only leaves', () => {
    render(<Harness />);
    const button = screen.getByTestId('distraction-free-toggle');
    expect(button).toHaveTextContent(strings.distractionFree.enter);
    fireEvent.click(button);
    expect(isOn()).toBe(true);
    expect(button).toHaveTextContent(strings.distractionFree.leave);
    press('Escape');
    expect(isOn()).toBe(false);
    press('Escape');
    expect(isOn()).toBe(false);
    press('\\');
    expect(isOn()).toBe(true);
    press('\\');
    expect(isOn()).toBe(false);
  });

  it('leave Esc and backslash to a text box', () => {
    render(<Harness />);
    press('\\', screen.getByTestId('box'));
    expect(isOn()).toBe(false);
    press('\\');
    press('Escape', screen.getByTestId('box'));
    expect(isOn()).toBe(true);
  });

  it('leave Esc to a handler that uses it, even one added later', () => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault();
    };
    const { rerender } = render(<Harness />);
    rerender(<Harness onEscape={onEscape} />);
    press('\\');
    press('Escape');
    expect(isOn()).toBe(true);
  });

  it('show a notice only while the mode is on', () => {
    render(<Harness />);
    expect(screen.queryByTestId('note')).toBeNull();
    press('\\');
    expect(screen.getByTestId('distraction-free-notices')).toContainElement(
      screen.getByTestId('note'),
    );
    press('\\');
    expect(screen.queryByTestId('note')).toBeNull();
  });
});
