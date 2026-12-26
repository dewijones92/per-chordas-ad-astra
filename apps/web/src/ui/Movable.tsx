import { useLayoutEffect, useRef, useState } from 'react';
import './movable.css';

export function useMovableHost(): HTMLElement {
  const [host] = useState(() => {
    const el = document.createElement('div');
    el.className = 'movable';
    return el;
  });
  return host;
}

export function MovableSlot({ host }: { host: HTMLElement }) {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    slot.current?.append(host);
  }, [host]);
  return <div ref={slot} className="movable" />;
}
