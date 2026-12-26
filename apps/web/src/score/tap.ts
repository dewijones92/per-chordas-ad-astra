import type { Spot } from './pinch.ts';

const TAP_MS = 400;
const TAP_SLOP = 10;
const TURN_SHARE = 0.25;

export interface TapEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  clientX: number;
  clientY: number;
  timeStamp: number;
}

export type TapZone = 'previous' | 'next' | 'middle';

export function tapZone(x: number, width: number): TapZone {
  if (x < width * TURN_SHARE) return 'previous';
  return x > width * (1 - TURN_SHARE) ? 'next' : 'middle';
}

export class TapWatch {
  private down: TapEvent | null = null;

  press(event: TapEvent): void {
    const { pointerId, pointerType, isPrimary, clientX, clientY, timeStamp } = event;
    this.down =
      pointerType === 'touch' && isPrimary
        ? { pointerId, pointerType, isPrimary, clientX, clientY, timeStamp }
        : null;
  }

  drop(): void {
    this.down = null;
  }

  release(event: TapEvent): Spot | null {
    const from = this.down;
    this.down = null;
    if (from?.pointerId !== event.pointerId) return null;
    if (event.timeStamp - from.timeStamp > TAP_MS) return null;
    const moved = Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY);
    return moved > TAP_SLOP ? null : { x: event.clientX, y: event.clientY };
  }
}
