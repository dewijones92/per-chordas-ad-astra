import { useEffect } from 'react';

export const REST_AFTER_MS = 20 * 60_000;

export type AwakeReason = 'open' | 'busy';

export interface WakeSentinel {
  readonly released: boolean;
  release: () => Promise<void>;
}

export interface WakeSource {
  request: () => Promise<WakeSentinel> | null;
  visible: () => boolean;
  now: () => number;
}

export function wantsAwake(
  held: Readonly<Record<AwakeReason, number>>,
  sinceInputMs: number,
): boolean {
  return held.busy > 0 || (held.open > 0 && sinceInputMs < REST_AFTER_MS);
}

export class StayAwake {
  private readonly held: Record<AwakeReason, number> = { open: 0, busy: 0 };
  private lastInput: number;
  private sentinel: WakeSentinel | null = null;
  private asking = false;
  private timer: number | undefined;

  constructor(private readonly source: WakeSource) {
    this.lastInput = source.now();
  }

  hold(reason: AwakeReason): () => void {
    this.held[reason] += 1;
    this.lastInput = this.source.now();
    this.check();
    let holding = true;
    return () => {
      if (!holding) return;
      holding = false;
      this.held[reason] -= 1;
      this.check();
    };
  }

  readonly touched = (): void => {
    this.lastInput = this.source.now();
    if (!this.sentinel || this.sentinel.released) this.check();
  };

  readonly check = (): void => {
    window.clearTimeout(this.timer);
    if (!this.wanted()) {
      this.letGo();
      return;
    }
    if (this.held.busy === 0) {
      const left = REST_AFTER_MS - (this.source.now() - this.lastInput);
      this.timer = window.setTimeout(this.check, Math.max(1000, left));
    }
    if (this.asking || (this.sentinel && !this.sentinel.released)) return;
    this.ask();
  };

  private wanted(): boolean {
    return this.source.visible() && wantsAwake(this.held, this.source.now() - this.lastInput);
  }

  private ask(): void {
    const request = this.source.request();
    if (!request) return;
    this.asking = true;
    request.then(
      (sentinel) => {
        this.asking = false;
        this.sentinel = sentinel;
        console.info('dewidebug screen kept awake', { ...this.held });
        if (!this.wanted()) this.letGo();
      },
      (error: unknown) => {
        this.asking = false;
        console.info('dewidebug screen may sleep: the browser said no', { error: String(error) });
      },
    );
  }

  private letGo(): void {
    const { sentinel } = this;
    this.sentinel = null;
    if (!sentinel || sentinel.released) return;
    console.info('dewidebug screen may sleep again', { ...this.held });
    sentinel.release().catch((error: unknown) => {
      console.info('dewidebug screen lock did not let go', { error: String(error) });
    });
  }
}

const stayAwake = new StayAwake({
  request: () => ('wakeLock' in navigator ? navigator.wakeLock.request('screen') : null),
  visible: () => document.visibilityState === 'visible',
  now: () => Date.now(),
});

let listening = false;

function listen(): void {
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', stayAwake.check);
  window.addEventListener('pointerdown', stayAwake.touched, { capture: true, passive: true });
  window.addEventListener('keydown', stayAwake.touched, { capture: true, passive: true });
}

export function useStayAwake(reason: AwakeReason, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    listen();
    return stayAwake.hold(reason);
  }, [reason, on]);
}
