import { clampLookAhead } from '@pcaa/shared';
import { clampZoom } from './zoom.ts';

export interface Spot {
  x: number;
  y: number;
}

export function middleOf(a: Spot, b: Spot): Spot {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function spreadOf(a: Spot, b: Spot): number {
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
}

export function pinchedZoom(zoom: number, ratio: number): number {
  return clampZoom(zoom * ratio);
}

export function pinchedLookAhead(seconds: number, ratio: number): number {
  return clampLookAhead(seconds / ratio);
}

const px = (value: number): string => `${String(value)}px`;

export function underFingers(corner: Spot, grabbed: Spot, middle: Spot, scale: number): Spot {
  return {
    x: middle.x - corner.x - scale * grabbed.x,
    y: middle.y - corner.y - scale * grabbed.y,
  };
}

export class PinchPreview {
  private readonly scroll: Spot;
  private readonly parts: { el: HTMLElement; corner: Spot; grabbed: Spot }[];

  constructor(
    private readonly view: HTMLElement,
    elements: readonly HTMLElement[],
    middle: Spot,
  ) {
    this.scroll = { x: view.scrollLeft, y: view.scrollTop };
    this.parts = elements.map((el) => {
      const box = el.getBoundingClientRect();
      const corner = { x: box.left, y: box.top };
      return { el, corner, grabbed: { x: middle.x - corner.x, y: middle.y - corner.y } };
    });
  }

  show(middle: Spot, scale: number): void {
    const moved = {
      x: this.view.scrollLeft - this.scroll.x,
      y: this.view.scrollTop - this.scroll.y,
    };
    for (const { el, corner, grabbed } of this.parts) {
      const now = { x: corner.x - moved.x, y: corner.y - moved.y };
      const by = underFingers(now, grabbed, middle, scale);
      el.style.transformOrigin = '0 0';
      el.style.transform = `translate(${px(by.x)}, ${px(by.y)}) scale(${String(scale)})`;
    }
  }

  clear(): void {
    for (const { el } of this.parts) {
      el.style.transform = '';
      el.style.transformOrigin = '';
    }
  }
}

export interface Grip {
  el: HTMLElement;
  x: number;
  y: number;
}

export function gripAt(elements: readonly HTMLElement[], middle: Spot): Grip | null {
  let best: { el: HTMLElement; box: DOMRect; away: number } | null = null;
  for (const el of elements) {
    const box = el.getBoundingClientRect();
    const away = Math.hypot(
      Math.max(box.left - middle.x, 0, middle.x - box.right),
      Math.max(box.top - middle.y, 0, middle.y - box.bottom),
    );
    if (!best || away < best.away) best = { el, box, away };
  }
  if (!best || best.box.width === 0 || best.box.height === 0) return null;
  return {
    el: best.el,
    x: (middle.x - best.box.left) / best.box.width,
    y: (middle.y - best.box.top) / best.box.height,
  };
}

export function scrollGripTo(view: HTMLElement, grip: Grip, middle: Spot): void {
  const box = grip.el.getBoundingClientRect();
  view.scrollLeft += box.left + grip.x * box.width - middle.x;
  view.scrollTop += box.top + grip.y * box.height - middle.y;
}
