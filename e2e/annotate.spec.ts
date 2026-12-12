import { expect, test, type Page } from '@playwright/test';
import { createPiece, eventuallyInRemote, remoteLog, waitForGitHub } from './support/helpers.ts';
import { tips } from '../apps/web/src/strings.ts';

interface Doc {
  pages: Record<string, { kind: string; text?: string; glyph?: string }[]>;
}

async function layerBox(page: Page) {
  const layer = page.getByTestId('annotation-layer-1');
  await expect(layer).toBeVisible();
  const box = await layer.boundingBox();
  if (!box) throw new Error('no layer box');
  return box;
}

test('drawings, stamps and text are saved to GitHub and survive a reload', async ({ page }) => {
  await createPiece(page, 'Annotated Etude');
  const box = await layerBox(page);

  await page.mouse.move(box.x + 60, box.y + 80);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + 60 + i * 6, box.y + 80 + (i % 5) * 3);
  await page.mouse.up();

  await page.keyboard.press('s');
  await page.getByRole('button', { name: 'Finger 3' }).click();
  await page.mouse.click(box.x + 150, box.y + 160);

  await page.keyboard.press('t');
  await page.mouse.click(box.x + 80, box.y + 220);
  await page.getByTestId('text-editor').fill('Slow! 60 bpm first');
  await page.keyboard.press('Control+Enter');

  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '3');
  await waitForGitHub(page);
  const doc = JSON.parse(
    await eventuallyInRemote('pieces/annotated-etude/annotations/annotated-etude.pdf.json', (t) =>
      t.includes('Slow!'),
    ),
  ) as Doc;
  expect(doc.pages['1']?.map((i) => i.kind)).toEqual(['stroke', 'stamp', 'text']);
  expect(doc.pages['1']?.[1]?.glyph).toBe('3');

  await page.reload();
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '3');
});

test('undo, redo and the eraser change what is saved', async ({ page }) => {
  await createPiece(page, 'Eraser Study');
  const box = await layerBox(page);
  await page.keyboard.press('r');
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '1');

  const file = 'pieces/eraser-study/annotations/eraser-study.pdf.json';
  await eventuallyInRemote(file, (t) => t.includes('"rect"'));

  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '0');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '1');

  await page.keyboard.press('e');
  await page.mouse.move(box.x + 90, box.y + 130);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 130, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '0');
  await eventuallyInRemote(
    file,
    (t) => (JSON.parse(t) as { pages: Record<string, unknown> }).pages['1'] === undefined,
  );
});

test('a bookmark is saved and jumps back to its page', async ({ page }) => {
  await createPiece(page, 'Long Piece');
  await expect(page.getByTestId('score-scroller')).toHaveAttribute('data-mode', 'page');
  await expect(page.locator('.page')).toHaveCount(3);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(800);
  page.once('dialog', (d) => void d.accept('Bars 17-32'));
  await page.getByTestId('add-bookmark').click();
  const jump = page
    .getByTestId('jump-bar')
    .getByRole('button', { name: 'Bars 17-32', exact: true });
  await expect(jump).toBeVisible();
  const piece = JSON.parse(
    await eventuallyInRemote('pieces/long-piece/piece.json', (t) => t.includes('Bars 17-32')),
  ) as {
    bookmarks: { page: number }[];
  };
  expect(piece.bookmarks[0]?.page).toBe(2);

  await page.keyboard.press('Home');
  await page.getByTestId('score-scroller').evaluate((el) => {
    el.scrollTop = 0;
  });
  await jump.click();
  await expect
    .poll(() => page.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(300);
});

test('bookmarks from two browsers are kept one at a time, and a browser that still shows a deleted one cannot bring it back', async ({
  browser,
  page,
}) => {
  const id = await createPiece(page, 'Two Browsers');
  await expect(page.locator('.page')).toHaveCount(3);
  const laptop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const other = await laptop.newPage();
  await other.goto(`/piece/${id}`);
  await expect(other.locator('.page')).toHaveCount(3);
  await page.waitForTimeout(800);

  const add = async (who: Page, name: string) => {
    who.once('dialog', (d) => void d.accept(name));
    await who.getByTestId('add-bookmark').click();
    await expect(
      who.getByTestId('jump-bar').getByRole('button', { name, exact: true }),
    ).toBeVisible();
  };
  const stored = async () =>
    (
      (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
        bookmarks: { name: string }[];
      }
    ).bookmarks.map((b) => b.name);

  await add(page, 'First');
  await add(other, 'Second');
  await expect.poll(stored).toEqual(['First', 'Second']);

  await page.getByRole('button', { name: tips.piece.deleteBookmark('First') }).click();
  await expect.poll(stored).toEqual(['Second']);

  await other.getByRole('button', { name: tips.piece.deleteBookmark('Second') }).click();
  await expect.poll(stored).toEqual([]);
  await laptop.close();
});

test('a long score only draws the pages near the screen, and redraws them on the way back', async ({
  page,
}) => {
  await createPiece(page, 'Long Book', { pages: 40 });
  await expect(page.locator('.page')).toHaveCount(40);
  await page.waitForTimeout(800);
  const drawn = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLCanvasElement>('.page canvas')].filter((c) => c.width > 0)
          .length,
    );
  const width = (n: number) =>
    page.evaluate(
      (n) =>
        document.querySelector<HTMLCanvasElement>(`.page[data-page="${String(n)}"] canvas`)
          ?.width ?? 0,
      n,
    );
  expect(await drawn()).toBeLessThan(8);
  await page.locator('.page[data-page="40"]').scrollIntoViewIfNeeded();
  await expect.poll(() => width(40)).toBeGreaterThan(0);
  expect(await width(1)).toBe(0);
  await page.locator('.page[data-page="1"]').scrollIntoViewIfNeeded();
  await expect.poll(() => width(1)).toBeGreaterThan(0);
  expect(await drawn()).toBeLessThan(8);
});

test('drawings survive failed saves and reach GitHub once the server answers again', async ({
  page,
}) => {
  await createPiece(page, 'Flaky Network');
  let failures = 0;
  await page.route('**/api/pieces/flaky-network/annotations/**', async (route) => {
    if (route.request().method() === 'PATCH' && failures < 2) {
      failures += 1;
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: '{"error":"Bad gateway"}',
      });
      return;
    }
    await route.continue();
  });
  await page.keyboard.press('s');
  await page.waitForTimeout(400);
  const box = await page.getByTestId('annotation-layer-1').boundingBox();
  if (!box) throw new Error('no layer');
  const pageBox = () => page.locator('.page[data-page="1"]').boundingBox();
  const before = await pageBox();
  expect(before).not.toBeNull();
  await page.mouse.click(box.x + 100, box.y + 100);
  await expect(page.getByTestId('drawings-save-error')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await pageBox()).toEqual(before);
  await page.mouse.click(box.x + 160, box.y + 100);
  const doc = await eventuallyInRemote(
    'pieces/flaky-network/annotations/flaky-network.pdf.json',
    (t) => (JSON.parse(t) as { pages: Record<string, unknown[]> }).pages['1']?.length === 2,
  );
  expect(failures).toBe(2);
  expect(doc).toContain('"stamp"');
  await expect(page.getByTestId('drawings-save-error')).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await pageBox()).toEqual(before);
});

test('two tabs drawing on one score keep each other’s marks, and an undo in one takes only its own', async ({
  page,
}) => {
  const id = await createPiece(page, 'Two Tabs');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await layerBox(other);
  const held = async () => {
    const res = await page.request.get(`/api/pieces/${id}/annotations/two-tabs.pdf`);
    const doc = (await res.json()) as Doc;
    return Object.values(doc.pages)
      .flat()
      .map((i) => i.glyph ?? i.kind)
      .sort();
  };
  const stamp = async (tab: Page, finger: string, x: number) => {
    const box = await layerBox(tab);
    await tab.bringToFront();
    await tab.keyboard.press('s');
    await tab.getByRole('button', { name: `Finger ${finger}` }).click();
    await tab.mouse.click(box.x + x, box.y + 120);
  };

  await stamp(page, '1', 80);
  await expect.poll(held).toEqual(['1']);
  await stamp(other, '2', 200);
  await expect.poll(held).toEqual(['1', '2']);

  await page.bringToFront();
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '0');
  await expect.poll(held).toEqual(['2']);

  await page.reload();
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '1');
  await other.close();
});

test('a page turns a quarter at a time, its drawings turn with it, drawing still lands under the pen, and the turn is kept', async ({
  page,
}) => {
  await createPiece(page, 'Turned Etude');
  const layer = page.getByTestId('annotation-layer-1');
  const box = await layerBox(page);
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 40 + i * 4, box.y + 40 + i * 2);
  await page.mouse.up();
  await expect(layer).toHaveAttribute('data-items', '1');
  await waitForGitHub(page);

  const sheet = page.locator('.page[data-page="1"]');
  await expect(sheet).toHaveAttribute('data-turn', '0');
  await page.getByTestId('turn-page-1').click();
  await expect(sheet).toHaveAttribute('data-turn', '90');
  const turned = await sheet.boundingBox();
  if (!turned) throw new Error('no page box');
  expect(turned.width).toBeGreaterThan(turned.height);
  const first = await layer.locator(':scope > *').first().boundingBox();
  if (!first) throw new Error('no stroke box');
  expect(first.x - turned.x).toBeGreaterThan(turned.width / 2);
  expect(first.y - turned.y).toBeLessThan(turned.height / 3);

  const at = { x: turned.x + turned.width * 0.3, y: turned.y + turned.height * 0.6 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(at.x + i * 4, at.y + i * 2);
  await page.mouse.up();
  await expect(layer).toHaveAttribute('data-items', '2');
  const second = await layer.locator(':scope > *').nth(1).boundingBox();
  if (!second) throw new Error('no second stroke box');
  expect(Math.abs(second.x - at.x)).toBeLessThan(12);
  expect(Math.abs(second.y - at.y)).toBeLessThan(12);

  await eventuallyInRemote('pieces/turned-etude/annotations/turned-etude.pdf.json', (t) =>
    t.includes('"turns"'),
  );
  expect(remoteLog('%B').join('\n')).toContain("Turn 'Turned Etude' (turned-etude.pdf p.1 to 90°)");
  await page.reload();
  await expect(page.locator('.page[data-page="1"]')).toHaveAttribute('data-turn', '90');
  await page.getByTestId('turn-page-1').click();
  await expect(page.locator('.page[data-page="1"]')).toHaveAttribute('data-turn', '180');
});
