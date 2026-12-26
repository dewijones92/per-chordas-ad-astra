import { useEffect, useState } from 'react';

export const LONG_PRESS_MS = 500;
const SLOP = 10;

export interface PressEvent {
  pointerType: string;
  clientX: number;
  clientY: number;
}

type Opener = (x: number, y: number) => void;

export class LongPress {
  private opener: Opener = () => undefined;
  private timer: number | undefined;
  private from: { x: number; y: number } | null = null;
  private opened = false;

  opens(opener: Opener): void {
    this.opener = opener;
  }

  press(event: PressEvent): void {
    this.cancel();
    if (event.pointerType === 'mouse') return;
    const from = { x: event.clientX, y: event.clientY };
    this.from = from;
    this.timer = window.setTimeout(() => {
      console.info('dewidebug long press', from);
      this.from = null;
      this.opened = true;
      this.opener(from.x, from.y);
    }, LONG_PRESS_MS);
  }

  move(event: PressEvent): void {
    const from = this.from;
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) this.stop();
  }

  release(): boolean {
    const opened = this.opened;
    this.cancel();
    return opened;
  }

  cancel(): void {
    this.stop();
    this.opened = false;
  }

  opensMenu(): boolean {
    if (this.opened) return false;
    if (this.from) this.opened = true;
    this.stop();
    return true;
  }

  private stop(): void {
    window.clearTimeout(this.timer);
    this.from = null;
  }
}

export function useLongPress(opener: Opener): LongPress {
  const [press] = useState(() => new LongPress());
  useEffect(() => {
    press.opens(opener);
  }, [press, opener]);
  useEffect(
    () => () => {
      press.cancel();
    },
    [press],
  );
  return press;
}
