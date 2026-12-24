import { useRef } from 'react';

const MIN_HEIGHT = 40;
const KEY_STEP = 24;
const ROOM_BELOW = 200;
const CLICK_SLOP = 3;

interface Bounds {
  from: number;
  max: number;
}

interface Drag extends Bounds {
  y: number;
  to: number;
  moved: boolean;
}

function boundsOf(handle: HTMLElement): Bounds {
  const above = handle.previousElementSibling;
  const box = handle.parentElement;
  const neck = box?.querySelector('.fretboard')?.getBoundingClientRect().height ?? 0;
  return {
    from: above?.getBoundingClientRect().height ?? 0,
    max: Math.max(MIN_HEIGHT, (box?.getBoundingClientRect().height ?? 0) - ROOM_BELOW - neck),
  };
}

const clamp = (height: number, max: number) =>
  Math.round(Math.min(max, Math.max(MIN_HEIGHT, height)));

export function ResizeHandle({
  label,
  testId,
  onDrag,
  onDone,
}: {
  label: string;
  testId: string;
  onDrag: (height: number) => void;
  onDone: (height: number | null) => void;
}) {
  const drag = useRef<Drag | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      title={label}
      tabIndex={0}
      className="playalong-resize"
      data-testid={testId}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const b = boundsOf(e.currentTarget);
        drag.current = { y: e.clientY, from: b.from, to: b.from, max: b.max, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        if (!d.moved && Math.abs(e.clientY - d.y) < CLICK_SLOP) return;
        d.moved = true;
        d.to = clamp(d.from + e.clientY - d.y, d.max);
        onDrag(d.to);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d?.moved) return;
        console.info('dewidebug resize by drag', { testId, from: d.from, to: d.to, max: d.max });
        onDone(d.to);
      }}
      onDoubleClick={() => {
        console.info('dewidebug resize back to automatic', { testId });
        onDone(null);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const b = boundsOf(e.currentTarget);
        const to = clamp(b.from + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP), b.max);
        console.info('dewidebug resize by key', { testId, key: e.key, from: b.from, to });
        onDone(to);
      }}
    />
  );
}
