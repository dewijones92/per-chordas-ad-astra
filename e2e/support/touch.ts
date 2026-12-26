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
