import { useEffect, useRef, type RefObject } from 'react';

const PEN_EVENTS = ['pointerdown', 'pointerup', 'pointercancel'] as const;

export function usePenDown(): RefObject<boolean> {
  const penDown = useRef(false);
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === 'pen') penDown.current = event.type === 'pointerdown';
    };
    for (const name of PEN_EVENTS) window.addEventListener(name, onPointer, true);
    return () => {
      for (const name of PEN_EVENTS) window.removeEventListener(name, onPointer, true);
    };
  }, []);
  return penDown;
}
