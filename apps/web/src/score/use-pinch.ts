import { useEffect, useEffectEvent } from 'react';
import { usePenDown } from '../annotate/use-pen-down.ts';
import { middleOf, spreadOf, type Spot } from './pinch.ts';

export interface PinchHandlers {
  begin: (middle: Spot, fingers: readonly [Spot, Spot]) => boolean;
  move: (middle: Spot, ratio: number) => void;
  end: (middle: Spot, ratio: number) => void;
}

const spotOf = (touch: Touch): Spot => ({ x: touch.clientX, y: touch.clientY });

function fingersOf(event: TouchEvent): readonly [Spot, Spot] | null {
  const [a, b] = [...event.touches];
  return a && b ? [spotOf(a), spotOf(b)] : null;
}

export function usePinch(target: HTMLElement | null, label: string, handlers: PinchHandlers): void {
  const begin = useEffectEvent((middle: Spot, fingers: readonly [Spot, Spot]) =>
    handlers.begin(middle, fingers),
  );
  const move = useEffectEvent((middle: Spot, ratio: number) => {
    handlers.move(middle, ratio);
  });
  const end = useEffectEvent((middle: Spot, ratio: number) => {
    handlers.end(middle, ratio);
  });
  const penDown = usePenDown();
  useEffect(() => {
    if (!target) return;
    let pinch: { spread: number; middle: Spot; ratio: number } | null = null;
    const onStart = (event: TouchEvent) => {
      if (pinch || penDown.current || event.touches.length !== 2) return;
      const inside = [...event.touches].every(
        (touch) => touch.target instanceof Node && target.contains(touch.target),
      );
      const fingers = fingersOf(event);
      if (!inside || !fingers) return;
      const middle = middleOf(...fingers);
      if (!begin(middle, fingers)) return;
      if (event.cancelable) event.preventDefault();
      pinch = { spread: spreadOf(...fingers), middle, ratio: 1 };
    };
    const onMove = (event: TouchEvent) => {
      const fingers = fingersOf(event);
      if (!pinch || !fingers) return;
      if (event.cancelable) event.preventDefault();
      pinch.middle = middleOf(...fingers);
      pinch.ratio = spreadOf(...fingers) / pinch.spread;
      move(pinch.middle, pinch.ratio);
    };
    const onEnd = (event: TouchEvent) => {
      if (!pinch || event.touches.length >= 2) return;
      const { middle, ratio } = pinch;
      pinch = null;
      console.info(`dewidebug ${label} pinch ended`, {
        ratio,
        cancelled: event.type !== 'touchend',
      });
      end(middle, ratio);
    };
    target.addEventListener('touchstart', onStart, { passive: false });
    target.addEventListener('touchmove', onMove, { passive: false });
    target.addEventListener('touchend', onEnd);
    target.addEventListener('touchcancel', onEnd);
    return () => {
      target.removeEventListener('touchstart', onStart);
      target.removeEventListener('touchmove', onMove);
      target.removeEventListener('touchend', onEnd);
      target.removeEventListener('touchcancel', onEnd);
    };
  }, [target, label, penDown]);
}
