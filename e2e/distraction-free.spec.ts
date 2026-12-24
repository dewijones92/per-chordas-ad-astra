import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece, settledBox } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const waltzXml = () => ({
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
});

const WHOLE_WINDOW = { x: 0, y: 0, width: 1440, height: 900 };

const toggle = (page: Page) => page.getByTestId('distraction-free-toggle');
const dock = (page: Page) => page.locator('.dock');
const toolbar = (page: Page) => page.locator('.score-area .toolbar-wrap');
const scroller = (page: Page) => page.getByTestId('score-scroller');
const inFullScreen = (page: Page) => page.evaluate(() => document.fullscreenElement !== null);

const pageAtTop = (page: Page) =>
  scroller(page).evaluate((el) => {
    const pages = [...el.querySelectorAll<HTMLElement>('.page')];
    const distance = (p: HTMLElement) => Math.abs(p.offsetTop - el.scrollTop - 24);
    const nearest = pages.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return distance(nearest) < 40 ? Number(nearest.dataset['page']) : null;
  });

const pagesInTopRow = (page: Page) =>
  scroller(page).evaluate((el) => {
    const view = el.getBoundingClientRect();
    return [...el.querySelectorAll<HTMLElement>('.page')]
      .filter((p) => {
        const box = p.getBoundingClientRect();
        const atTop = Math.abs(box.top - view.top) < 40;
        return atTop && box.left >= view.left && box.right <= view.right;
      })
      .map((p) => Number(p.dataset['page']));
  });

const savedLayout = async (page: Page) => {
  const resume = (await (await page.request.get('/api/resume')).json()) as {
    viewMode: { mode: string } | null;
  };
  return resume.viewMode?.mode;
};

const boxOf = (page: Page, selector: string) => page.locator(selector).boundingBox();

async function sureBoxOf(page: Page, selector: string) {
  const box = await boxOf(page, selector);
  if (!box) throw new Error(`${selector} is not on screen`);
  return box;
}

async function moveMouse(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x - 30, y);
  await page.mouse.move(x, y, { steps: 3 });
}

async function fakeFullScreen(page: Page, how: 'granted' | 'refused'): Promise<void> {
  await page.addInitScript((answer) => {
    let element: Element | null = null;
    const change = (next: Element | null) => {
      element = next;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    Object.defineProperty(document, 'fullscreenElement', { get: () => element });
    Element.prototype.requestFullscreen = function (this: Element) {
      if (answer === 'refused') return Promise.reject(new TypeError('Permissions check failed'));
      change(this);
      return Promise.resolve();
    };
    document.exitFullscreen = () => {
      change(null);
      return Promise.resolve();
    };
  }, how);
}

test('the score fills the screen, its controls come and go over it, and the page you are on stays', async ({
  page,
}) => {
  await createPiece(page, 'Quiet Etude');
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pageAtTop(page)).toBe(2);

  await expect(toggle(page)).toHaveText(strings.distractionFree.enter);
  await toggle(page).click();
  await expect.poll(() => inFullScreen(page)).toBe(true);
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.getByTestId('piece-title')).toBeHidden();
  await expect.poll(() => boxOf(page, '.score-frame')).toEqual(WHOLE_WINDOW);
  await expect.poll(() => pageAtTop(page)).toBe(2);

  await moveMouse(page, 200, 500);
  await expect(dock(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  await expect(page.getByTestId('jump-bar')).toBeVisible();
  await expect(toggle(page)).toHaveText(strings.distractionFree.leave);
  const shown = await boxOf(page, '.page[data-page="2"]');
  await page.screenshot({ path: 'evidence/distraction-free-score-controls.png' });

  await expect(dock(page)).toBeHidden();
  await expect(toolbar(page)).toBeHidden();
  await expect(page.getByTestId('jump-bar')).toBeHidden();
  await expect(page.getByTestId('turn-page-2')).toBeHidden();
  expect(await boxOf(page, '.score-frame')).toEqual(WHOLE_WINDOW);
  expect(await boxOf(page, '.page[data-page="2"]')).toEqual(shown);
  await page.screenshot({ path: 'evidence/distraction-free-score.png' });

  await moveMouse(page, 300, 500);
  await expect(dock(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  expect(await boxOf(page, '.page[data-page="2"]')).toEqual(shown);
  await expect(dock(page)).toBeHidden();
  await expect(toolbar(page)).toBeHidden();

  await page.keyboard.press('Tab');
  await expect(toolbar(page)).toBeVisible();
  await expect(toolbar(page).locator(':focus')).toHaveCount(1);
  expect(await boxOf(page, '.page[data-page="2"]')).toEqual(shown);

  await page.keyboard.press('Escape');
  await expect(page.locator('.topbar')).toBeVisible();
  await expect.poll(() => inFullScreen(page)).toBe(false);
  await expect(toolbar(page)).toBeVisible();
  await expect.poll(() => pageAtTop(page)).toBe(2);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('\\');
  await expect(page.locator('.topbar')).toBeHidden();
  await expect.poll(() => pageAtTop(page)).toBe(3);
  await page.keyboard.press('\\');
  await expect(page.locator('.topbar')).toBeVisible();
  await expect.poll(() => pageAtTop(page)).toBe(3);
});

test('in the Two layout the same two pages stay on screen', async ({ page }) => {
  await fakeFullScreen(page, 'granted');
  await createPiece(page, 'Quiet Duet', { pages: 6 });
  await expect(page.locator('.page canvas').first()).toBeVisible();
  try {
    await page.locator('[data-view="spread"]').click();
    await expect(scroller(page)).toHaveAttribute('data-mode', 'spread');
    await expect.poll(() => savedLayout(page)).toBe('spread');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => pagesInTopRow(page)).toEqual([3, 4]);
    const width = async () => (await boxOf(page, '.page[data-page="3"]'))?.width ?? 0;
    const before = await width();
    await page.keyboard.press('\\');
    await expect.poll(width).toBeGreaterThan(before + 20);
    await expect.poll(() => pagesInTopRow(page)).toEqual([3, 4]);
    await page.keyboard.press('\\');
    await expect.poll(width).toBeCloseTo(before, 0);
    await expect.poll(() => pagesInTopRow(page)).toEqual([3, 4]);

    page.once('dialog', (d) => void d.accept('Coda'));
    await page.getByTestId('add-bookmark').click();
    const bookmark = page
      .getByTestId('jump-bar')
      .getByRole('button', { name: 'Coda', exact: true });
    await expect(bookmark).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => pagesInTopRow(page)).toEqual([1, 2]);
    await bookmark.click();
    await page.keyboard.press('\\');
    await expect.poll(width).toBeGreaterThan(before + 20);
    await expect.poll(() => pagesInTopRow(page)).toEqual([3, 4]);
    await page.keyboard.press('\\');
  } finally {
    await page.reload();
    await page.locator('[data-view="page"]').click();
    await expect.poll(() => savedLayout(page)).toBe('page');
  }
});

test('a page key that turns no page saves no place, and one that does saves the new page', async ({
  page,
}) => {
  const places: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('resized before the new place was noted')) places.push(m.text());
  });
  await fakeFullScreen(page, 'granted');
  await createPiece(page, 'Quiet Start');
  await expect(page.locator('.page canvas').first()).toBeVisible();
  const width = async () => (await boxOf(page, '.page[data-page="1"]'))?.width ?? 0;
  const before = await width();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('\\');
  await expect.poll(width).toBeGreaterThan(before + 20);
  expect(places).toEqual([]);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('\\');
  await expect.poll(width).toBeCloseTo(before, 0);
  await expect.poll(() => places.length).toBe(1);
  await expect.poll(() => pageAtTop(page)).toBe(2);
});

test('Both and Notes keep the falling notes while they play, and a running take stays in sight', async ({
  page,
}) => {
  await fakeFullScreen(page, 'granted');
  await createPiece(page, 'Quiet Waltz');
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await expect(page.getByTestId('notation-svg')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('playalong-speed').fill('10');
  await page.keyboard.press('Enter');
  await page.getByTestId('playalong-countin').uncheck();

  await toggle(page).click();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.getByTestId('playalong-transpose')).toBeHidden();
  await expect(page.getByTestId('dock-playbar').getByTestId('playalong-play')).toBeVisible();
  await expect(page.getByTestId('playalong-compact')).toHaveCount(0);
  await expect.poll(async () => (await boxOf(page, '.playalong'))?.height).toBe(900);
  await page.keyboard.press('q');
  await page.keyboard.press('Space');

  await expect(dock(page)).toBeHidden();
  await expect(page.getByTestId('distraction-free-take')).toBeVisible();
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('playalong-bars')).toBeVisible();
  const quiet = await canvas.boundingBox();
  const score = await boxOf(page, '.score-frame');
  const at = Number(await canvas.getAttribute('data-position'));
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-position')))
    .toBeGreaterThan(at);
  await page.screenshot({ path: 'evidence/distraction-free-both.png' });

  await moveMouse(page, 900, 600);
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect(dock(page)).toBeVisible();
  await expect(page.getByTestId('distraction-free-take')).toBeVisible();
  expect(await canvas.boundingBox()).toEqual(quiet);
  expect(await boxOf(page, '.score-frame')).toEqual(score);
  const staveZoom = await sureBoxOf(page, '.notation-zoom');
  const side = await sureBoxOf(page, '.distraction-free-side');
  expect(staveZoom.x + staveZoom.width).toBeLessThan(side.x);
  await page.screenshot({ path: 'evidence/distraction-free-both-controls.png' });

  await page.getByTestId('dock-head').locator('[data-piece-view="notes"]').click();
  await expect(page.getByTestId('score-scroller')).toHaveCount(0);
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBeGreaterThan(1400);
  await moveMouse(page, 300, 600);
  await expect(dock(page)).toBeHidden();
  await page.screenshot({ path: 'evidence/distraction-free-notes.png' });
  await moveMouse(page, 400, 600);
  await expect(dock(page)).toBeVisible();

  await page.evaluate(() => document.exitFullscreen());
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(toggle(page)).toHaveText(strings.distractionFree.enter);
  await expect(page.getByTestId('playalong-transpose')).toBeVisible();
});

test('controls in use stay, a stroke keeps them away, and Esc first belongs to a picked note, a menu or a text', async ({
  page,
}) => {
  const stays: string[] = [];
  const shows: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('distraction-free controls shown')) shows.push(m.text());
    if (m.text().includes('distraction-free controls stay')) stays.push(m.text());
  });
  await fakeFullScreen(page, 'granted');
  await createPiece(page, 'Busy Hands');
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toHaveAttribute('data-blocks', /71:/);
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await page.keyboard.press('\\');
  await expect(page.locator('.topbar')).toBeHidden();

  const notes = await settledBox(page);
  const block = ((await canvas.getAttribute('data-blocks')) ?? '')
    .split(' ')
    .map((b) => b.split(':').map(Number))
    .find(([pitch]) => pitch === 71);
  if (!notes || !block) throw new Error('no B4 on the falling notes');
  await moveMouse(page, notes.x + (block[1] ?? 0), notes.y + (block[2] ?? 0));
  await expect(dock(page)).toBeHidden();
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId('finger-picked')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('finger-picked')).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeHidden();

  await page.getByTestId('playalong-bars').click({ button: 'right', position: { x: 12, y: 12 } });
  await expect(page.getByTestId('loop-context-menu')).toBeVisible();
  await expect.poll(() => stays.at(-1)).toContain('a menu or dialog is open');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('loop-context-menu')).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeHidden();

  await moveMouse(page, 1300, 300);
  await expect.poll(() => stays.at(-1)).toContain('the pointer is over them');
  await expect(dock(page)).toBeVisible();

  const layer = page.getByTestId('annotation-layer-1');
  const box = await layer.boundingBox();
  if (!box) throw new Error('no page to draw on');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 3 });
  await expect(dock(page)).toBeVisible();
  await page.mouse.down();
  await expect(dock(page)).toBeHidden({ timeout: 1500 });
  const showsBefore = shows.length;
  await page.mouse.move(x + 60, y + 20, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(x - 60, y + 60, { steps: 4 });
  await expect(layer).toHaveAttribute('data-items', '1');
  expect(await toolbar(page).isVisible()).toBe(false);
  expect(shows).toHaveLength(showsBefore);
  await page.mouse.move(x, 5, { steps: 4 });
  await expect(toolbar(page)).toBeVisible();
  await expect.poll(() => shows.length).toBe(showsBefore + 1);

  await toolbar(page).locator('[data-tool="text"]').click();
  await page.mouse.click(x, y + 100);
  const editor = page.getByTestId('text-editor');
  await expect(editor).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(page.locator('.topbar')).toBeVisible();
});

test('it works when full screen is refused, shows a save that failed, and a reload starts clean', async ({
  page,
}) => {
  await fakeFullScreen(page, 'refused');
  await createPiece(page, 'Stubborn Browser');
  const layer = page.getByTestId('annotation-layer-1');
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await page.keyboard.press('\\');
  await expect(page.locator('.topbar')).toBeHidden();
  await expect.poll(() => boxOf(page, '.score-frame')).toEqual(WHOLE_WINDOW);
  await expect(page.getByTestId('distraction-free-sync')).toHaveCount(0);

  await page.route('**/api/pieces/*/annotations/**', (route) =>
    route.request().method() === 'GET'
      ? route.fallback()
      : route.fulfill({ status: 502, body: 'bad gateway' }),
  );
  const box = await layer.boundingBox();
  if (!box) throw new Error('no page to draw on');
  await page.mouse.move(box.x + 100, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 240, { steps: 4 });
  await page.mouse.up();
  await expect(dock(page)).toBeHidden();
  await expect(page.getByTestId('distraction-free-sync')).toHaveAttribute('data-tone', 'error');
  await expect(page.getByTestId('drawings-save-error')).toBeVisible();
  const warning = await sureBoxOf(page, '.drawing-status-slot');
  expect(warning.y).toBeLessThan(20);
  expect(warning.width).toBeLessThan(600);
  await expect(dock(page)).toBeHidden();
  await page.screenshot({ path: 'evidence/distraction-free-trouble.png' });
  await page.unroute('**/api/pieces/*/annotations/**');
  await expect(page.getByTestId('distraction-free-sync')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('drawings-save-error')).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await expect(page.locator('.topbar')).toBeVisible();
  await page.keyboard.press('\\');
  await expect(page.locator('.topbar')).toBeHidden();
  await moveMouse(page, 200, 500);
  await page.getByTestId('dock-head').getByRole('link', { name: strings.piece.library }).click();
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/distraction-free/);
});
