import type { Page } from '@playwright/test';

export interface Spot {
  x: number;
  y: number;
}

export interface Box extends Spot {
  width: number;
  height: number;
}

export type Fingers = readonly Spot[];

export async function touches(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: Fingers) => {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fingers.map(({ x, y }, id) => ({ x, y, id })),
    });
  };
  const glide = async (from: Fingers, to: Fingers, steps = 8) => {
    await send('touchStart', from.slice(0, 1));
    if (from.length > 1) await send('touchStart', from);
    for (let step = 1; step <= steps; step += 1) {
      const at = from.map((spot, i) => {
        const end = to[i] ?? spot;
        return {
          x: spot.x + ((end.x - spot.x) * step) / steps,
          y: spot.y + ((end.y - spot.y) * step) / steps,
        };
      });
      await send('touchMove', at);
      await page.waitForTimeout(16);
    }
    await send('touchEnd', []);
  };
  const pen = async (from: Spot, to: Spot) => {
    const at = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', spot: Spot) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        ...spot,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: type === 'mouseMoved' ? 0 : 1,
        pointerType: 'pen',
      });
    await at('mousePressed', from);
    for (let step = 1; step <= 6; step += 1)
      await at('mouseMoved', {
        x: from.x + ((to.x - from.x) * step) / 6,
        y: from.y + ((to.y - from.y) * step) / 6,
      });
    await at('mouseReleased', to);
  };
  return { send, glide, pen };
}

export function outsideTheWindow(page: Page, selectors: readonly string[]): Promise<string[]> {
  return page.evaluate((each) => {
    const root = document.documentElement;
    const { clientWidth: width, clientHeight: height } = root;
    const lost = each.filter((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      if (!box || box.width === 0) return true;
      return (
        box.left < -0.5 || box.top < -0.5 || box.right > width + 0.5 || box.bottom > height + 0.5
      );
    });
    return root.scrollWidth > width ? [...lost, 'the page scrolls sideways'] : lost;
  }, selectors);
}

export function crampedControls(page: Page, within: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const container = document.querySelector(selector);
    if (!container) return [`${selector} is not on the page`];
    container.scrollTo(0, 0);
    const edge = container.getBoundingClientRect();
    const kinds = 'button, a, label, summary, select';
    const controls = [...container.querySelectorAll<HTMLElement>(kinds)]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => ({
        el,
        name: `${el.tagName.toLowerCase()} “${(el.ariaLabel ?? el.innerText).trim()}”`,
        boxes: [...el.getClientRects()].filter((box) => box.width > 0),
      }))
      .filter(({ boxes }) => boxes.length > 0);

    const isTooNarrow = (el: HTMLElement): boolean => {
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline')
        return true;
      const own = el.getBoundingClientRect();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode;
        if (text.parentElement?.closest('.visually-hidden, select, textarea')) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        const isOut = [...range.getClientRects()].some(
          (line) => line.width > 0 && (line.left < own.left - 1 || line.right > own.right + 1),
        );
        if (isOut) return true;
      }
      return false;
    };
    const meet = (a: DOMRect, b: DOMRect): boolean =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

    const problems = controls.flatMap(({ el, name, boxes }, i) => {
      const found: string[] = [];
      if (el.tagName !== 'SELECT' && isTooNarrow(el)) found.push(`${name} is wider than its box`);
      if (boxes.some((box) => box.left < edge.left - 1 || box.right > edge.right + 1))
        found.push(`${name} sticks out`);
      for (const other of controls.slice(i + 1)) {
        if (el.contains(other.el) || other.el.contains(el)) continue;
        if (boxes.some((box) => other.boxes.some((theirs) => meet(box, theirs))))
          found.push(`${name} lies over ${other.name}`);
      }
      return found;
    });
    return container.scrollWidth > container.clientWidth + 1
      ? [...problems, `${selector} scrolls sideways`]
      : problems;
  }, within);
}

export function rowsOfControls(page: Page, within: string): Promise<number> {
  return page.evaluate((selector) => {
    const middles = [...document.querySelectorAll<HTMLElement>(`${selector} :is(button, summary)`)]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => el.getBoundingClientRect())
      .map((box) => box.top + box.height / 2)
      .sort((a, b) => a - b);
    return middles.filter((middle, i) => i === 0 || middle - (middles[i - 1] ?? 0) > 12).length;
  }, within);
}
