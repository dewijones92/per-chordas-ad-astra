import { draws } from '../annotate/who-draws.ts';
import { ownsKey } from './shortcuts.ts';

export const REST_MS = 2500;
export const LIFT_MS = 600;
export const MOVE_PX = 4;
export const EDGE_PX = 40;

const CONTROLS = '.distraction-free-part';
const POPUPS = `[role="dialog"], [role="menu"], dialog[open], ${CONTROLS} .drive-menu[open]`;
const DRAWABLE = '.annotation-layer, .notation-layer, .falling-layer';

export interface FullScreen {
  active: () => boolean;
  enter: () => Promise<void>;
  exit: () => Promise<void>;
}

export interface DistractionFreeState {
  on: boolean;
  notices: HTMLElement | null;
}

interface KeyboardLock {
  lock?: (keys: string[]) => Promise<void>;
  unlock?: () => void;
}

const keyboardLock = (): KeyboardLock | undefined =>
  (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;

function keepEscapeForThePage(): void {
  const locking = keyboardLock()?.lock?.(['Escape']);
  if (!locking) {
    console.info('dewidebug distraction-free: this browser keeps Esc for leaving full screen');
    return;
  }
  locking.catch((error: unknown) => {
    console.info('dewidebug distraction-free: Esc stays with the browser', {
      error: String(error),
    });
  });
}

export const browserFullScreen: FullScreen = {
  active: () => document.fullscreenElement instanceof Element,
  enter: async () => {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    keepEscapeForThePage();
  },
  exit: async () => {
    keyboardLock()?.unlock?.();
    await document.exitFullscreen();
  },
};

const OFF: DistractionFreeState = { on: false, notices: null };

const closestTo = (target: EventTarget | null, selector: string): Element | null =>
  target instanceof Element ? target.closest(selector) : null;

const typesInto = (el: Element): boolean => !(el instanceof HTMLSelectElement) && ownsKey(el, 'a');

const nearEdge = (e: PointerEvent): boolean =>
  e.clientX < EDGE_PX ||
  e.clientY < EDGE_PX ||
  e.clientX > window.innerWidth - EDGE_PX ||
  e.clientY > window.innerHeight - EDGE_PX;

function listIsOpen(): boolean {
  try {
    return document.querySelector('select:open') !== null;
  } catch {
    return document.activeElement instanceof HTMLSelectElement;
  }
}

export class DistractionFree {
  private state = OFF;
  private awake = false;
  private inFullScreen = false;
  private timer: number | undefined;
  private wokenAt: { x: number; y: number } | null = null;
  private hovering = false;
  private drawing = false;
  private drawer: { id: number; type: string } | null = null;
  private focusByKeys = false;
  private lastHold: string | null = null;
  private readonly watchers = new Set<() => void>();

  constructor(private readonly screen: FullScreen) {}

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  readonly getState = (): DistractionFreeState => this.state;

  readonly setNotices = (notices: HTMLElement | null): void => {
    if (this.state.notices === notices) return;
    this.emit({ ...this.state, notices });
  };

  toggle(why: string): void {
    if (this.state.on) this.leave(why);
    else this.enter(why);
  }

  enter(why: string): void {
    if (this.state.on) return;
    console.info('dewidebug distraction-free on', { why });
    this.wokenAt = null;
    this.hovering = false;
    this.drawing = false;
    this.drawer = null;
    this.focusByKeys = false;
    this.inFullScreen = this.screen.active();
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerdown', this.onPress, true);
    window.addEventListener('pointerup', this.onLift, true);
    window.addEventListener('pointercancel', this.onLift, true);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('focusin', this.onFocus, true);
    document.addEventListener('fullscreenchange', this.onFullScreen);
    this.emit({ ...this.state, on: true });
    this.wake('just turned on');
    this.screen.enter().then(
      () => {
        if (this.state.on) {
          this.inFullScreen = this.screen.active();
          return;
        }
        console.info('dewidebug distraction-free: full screen came after leaving; closing it');
        this.closeFullScreen();
      },
      (error: unknown) => {
        console.info('dewidebug distraction-free: no full screen, staying in the window', {
          error: String(error),
        });
      },
    );
  }

  leave(why: string): void {
    if (!this.state.on) return;
    console.info('dewidebug distraction-free off', { why });
    window.clearTimeout(this.timer);
    window.removeEventListener('pointermove', this.onMove, true);
    window.removeEventListener('pointerdown', this.onPress, true);
    window.removeEventListener('pointerup', this.onLift, true);
    window.removeEventListener('pointercancel', this.onLift, true);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('focusin', this.onFocus, true);
    document.removeEventListener('fullscreenchange', this.onFullScreen);
    this.awake = false;
    this.inFullScreen = false;
    this.emit({ ...this.state, on: false });
    this.closeFullScreen();
  }

  tapped(): void {
    if (this.state.on) this.wake('the music was tapped');
  }

  private closeFullScreen(): void {
    if (!this.screen.active()) return;
    this.screen.exit().catch((error: unknown) => {
      console.warn('dewidebug distraction-free: full screen did not close', {
        error: String(error),
      });
    });
  }

  private emit(next: DistractionFreeState): void {
    this.state = next;
    this.paint();
    for (const watcher of this.watchers) watcher();
  }

  private paint(): void {
    document.body.classList.toggle('distraction-free', this.state.on);
    document.body.classList.toggle('distraction-free-awake', this.state.on && this.awake);
  }

  private wake(why: string): void {
    if (!this.awake) {
      this.awake = true;
      this.paint();
      console.info('dewidebug distraction-free controls shown', { why });
    }
    this.lastHold = null;
    this.waitForRest();
  }

  private sleep(why: string): void {
    window.clearTimeout(this.timer);
    if (!this.awake) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest(CONTROLS)) focused.blur();
    this.awake = false;
    this.paint();
    console.info('dewidebug distraction-free controls hidden', { why });
  }

  private waitForRest(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(this.onRest, REST_MS);
  }

  private heldBy(): string | null {
    if (document.querySelector(POPUPS)) return 'a menu or dialog is open';
    if (listIsOpen()) return 'a list is open';
    if (this.hovering && document.querySelector(`${CONTROLS}:hover`))
      return 'the pointer is over them';
    const focused = document.activeElement;
    if (focused?.closest(CONTROLS) && (this.focusByKeys || typesInto(focused)))
      return 'the keyboard is in them';
    return null;
  }

  private readonly onRest = (): void => {
    const why = this.heldBy();
    if (why === null) {
      this.sleep('the mouse rested');
      return;
    }
    if (why !== this.lastHold) console.info('dewidebug distraction-free controls stay', { why });
    this.lastHold = why;
    this.waitForRest();
  };

  private readonly onMove = (e: PointerEvent): void => {
    const from = this.wokenAt;
    if (!from) {
      this.wokenAt = { x: e.clientX, y: e.clientY };
      return;
    }
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < MOVE_PX) return;
    if (e.buttons !== 0) return;
    if (this.drawing) {
      if (closestTo(e.target, DRAWABLE) && !nearEdge(e)) return;
      this.drawing = false;
    }
    this.wokenAt = { x: e.clientX, y: e.clientY };
    this.hovering = e.pointerType !== 'touch';
    this.wake('the pointer moved');
  };

  private readonly onPress = (e: PointerEvent): void => {
    this.focusByKeys = false;
    this.hovering = e.pointerType !== 'touch';
    this.wokenAt = { x: e.clientX, y: e.clientY };
    const drawable = closestTo(e.target, DRAWABLE);
    if (drawable) {
      if (!draws(e.pointerType, drawable.getAttribute('data-finger-draws') === 'true')) return;
      this.drawing = true;
      if (e.pointerType !== 'touch' || this.drawer?.type !== 'pen')
        this.drawer = { id: e.pointerId, type: e.pointerType };
      this.sleep('drawing started');
      return;
    }
    if (e.pointerType !== 'mouse' || closestTo(e.target, CONTROLS))
      this.wake('the pointer was pressed');
  };

  private readonly onLift = (e: PointerEvent): void => {
    if (e.pointerId !== this.drawer?.id) return;
    this.drawer = null;
    if (!this.drawing || e.pointerType !== 'touch') return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.drawing = false;
      this.wake('the finger stopped drawing');
    }, LIFT_MS);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Tab') {
      this.focusByKeys = true;
      this.wake('Tab was pressed');
    } else if (this.awake && closestTo(e.target, CONTROLS)) {
      this.wake('a key was pressed in them');
    }
  };

  private readonly onFocus = (e: FocusEvent): void => {
    if (closestTo(e.target, CONTROLS)) this.wake('focus moved into them');
  };

  private readonly onFullScreen = (): void => {
    if (this.screen.active()) {
      this.inFullScreen = true;
      return;
    }
    if (!this.inFullScreen) return;
    this.leave('the browser left full screen');
  };
}

export const distractionFree = new DistractionFree(browserFullScreen);
