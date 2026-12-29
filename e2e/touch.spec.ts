import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { backToEnglish, createPiece, eventuallyInRemote, settledBox } from './support/helpers.ts';
import {
  crampedControls,
  outsideTheWindow,
  rowsOfControls,
  touches,
  type Box,
} from './support/touch.ts';

const waltz = {
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
};

interface Doc {
  pages: Record<string, { kind: string }[]>;
}

const PHONE = { width: 390, height: 844 };
const PHONE_ON_ITS_SIDE = { width: 844, height: 390 };
const TABLET = { width: 820, height: 1180 };
const TABLET_ON_ITS_SIDE = { width: 1180, height: 820 };

const view = (page: Page, name: string) => page.locator(`[data-piece-view="${name}"]`);
const tools = (page: Page) => page.getByTestId('piece-tools');
const bar = (page: Page) => page.getByTestId('piece-bar');
const layoutOf = (page: Page) => page.locator('html').getAttribute('data-layout');
const position = async (page: Page) =>
  Number(await page.getByTestId('playalong-canvas').getAttribute('data-position'));

async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox();
  if (!box) throw new Error(`${String(part)} is not on the screen`);
  return box;
}

const PARTS = [
  '.piece-head a',
  '[data-testid="piece-title"]',
  '[data-testid="piece-bar"]',
  '[data-testid="piece-tools-button"]',
  '[data-piece-view="notes"]',
  '[data-testid="playalong-play"]',
  '[data-testid="playalong-position"]',
];

const TOOLS = '[data-testid="piece-tools"]';
const HEAD = '[data-testid="dock-head"]';
const BAR = '[data-testid="piece-bar"]';
const LANGUAGES = [
  ['zh-Hant-TW', 'language-zh'],
  ['en-GB', 'language-en'],
] as const;

async function pieceWithScoreAndVersions(page: Page, title: string): Promise<string> {
  const id = await createPiece(page, title);
  for (const name of ['Easy Waltz.musicxml', 'Full Waltz.musicxml']) {
    const uploaded = page.waitForResponse(
      (response) => response.request().method() !== 'GET' && response.url().includes('/music'),
    );
    await page.getByTestId('upload-music').setInputFiles({ ...waltz, name });
    expect((await uploaded).ok()).toBe(true);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  }
  await expect(page.getByTestId('piece-versions')).toBeVisible();
  return id;
}

async function openEveryTool(
  page: Page,
  id: string,
  [code, language]: (typeof LANGUAGES)[number],
): Promise<void> {
  await page.goto('/tools');
  await page.getByTestId(language).tap();
  await expect(page.locator('html')).toHaveAttribute('lang', code);
  await page.goto(`/piece/${id}`);
  await page.getByTestId('piece-tools-button').tap();
  await page.getByTestId('playalong-compact').tap();
  await expect(page.getByTestId('playalong-play-on')).toBeVisible();
  await expect(tools(page).getByTestId('version-card')).toHaveCount(2);
  await tools(page).evaluate((sheet) => {
    for (const section of sheet.querySelectorAll('details')) section.open = true;
  });
  await expect(tools(page).locator('.file-list:not(.version-list)')).toBeVisible();
  await expect(tools(page).locator('details:not([open])')).toHaveCount(0);
}

async function savedView(page: Page, id: string): Promise<string | undefined> {
  const resume = (await (await page.request.get('/api/resume')).json()) as {
    pieceView: Record<string, { mode: string } | undefined>;
  };
  return resume.pieceView[id]?.mode;
}

test.afterEach(async ({ page }) => {
  await backToEnglish(page);
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('the music has the screen, the tools come over it without stopping it, and Both stays kept for the laptop', async ({
    page,
  }) => {
    const id = await createPiece(page, 'Pocket Etude');
    await page.getByTestId('upload-music').setInputFiles(waltz);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
    expect(await layoutOf(page)).toBe('phone');
    await expect(view(page, 'split')).toHaveCount(0);
    await expect(view(page, 'notes')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => savedView(page, id)).toBe('split');

    await settledBox(page);
    expect(await outsideTheWindow(page, PARTS)).toEqual([]);
    await expect(tools(page)).toBeHidden();
    const barAtRest = await boxOf(bar(page));
    const canvas = await boxOf(page.getByTestId('playalong-canvas'));
    expect(canvas.y + canvas.height).toBeLessThanOrEqual(barAtRest.y + 1);
    await page.screenshot({ path: 'evidence/phone-notes.png' });

    await page.getByTestId('playalong-play').tap();
    await expect.poll(() => position(page)).toBeGreaterThan(0.2);
    expect(await boxOf(bar(page))).toEqual(barAtRest);
    await page.getByTestId('piece-tools-button').tap();
    await expect(tools(page)).toBeVisible();
    await expect(page.getByTestId('playalong-wait')).toBeVisible();
    await expect(tools(page).getByTestId('notation-zoom-level')).toHaveText('100%');
    expect(await outsideTheWindow(page, ['[data-testid="piece-tools"]', ...PARTS])).toEqual([]);
    const sheet = await boxOf(tools(page));
    expect(sheet.y + sheet.height).toBeLessThanOrEqual(barAtRest.y + 1);
    const bars = await boxOf(page.getByTestId('playalong-bars'));
    expect(sheet.y).toBeGreaterThanOrEqual(bars.y + bars.height);
    const heard = await position(page);
    await expect.poll(() => position(page)).toBeGreaterThan(heard);
    await page.screenshot({ path: 'evidence/phone-tools.png' });
    await page.getByTestId('piece-tools-close').tap();
    await expect(tools(page)).toBeHidden();
    await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');

    await page.setViewportSize(PHONE_ON_ITS_SIDE);
    await expect.poll(() => layoutOf(page)).toBe('phone');
    await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('playalong-play').tap();
    await settledBox(page);
    expect(await outsideTheWindow(page, PARTS)).toEqual([]);
    await page.screenshot({ path: 'evidence/phone-on-its-side.png' });
    expect(await savedView(page, id)).toBe('split');
  });

  test('every button and label in the tools has room for its words, in both languages, and the bar has two rows', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await pieceWithScoreAndVersions(page, 'Roomy Pocket Etude');
    for (const spoken of LANGUAGES) {
      const [code] = spoken;
      await openEveryTool(page, id, spoken);
      expect(await crampedControls(page, TOOLS), code).toEqual([]);
      expect(await crampedControls(page, BAR), code).toEqual([]);
      expect(await rowsOfControls(page, BAR), code).toBe(2);
      expect(await rowsOfControls(page, HEAD), code).toBe(1);
      expect((await boxOf(page.locator(HEAD))).height).toBeLessThan(70);
      for (const button of await bar(page).getByRole('button').all())
        expect((await boxOf(button)).height).toBeGreaterThanOrEqual(40);
      await expect(tools(page).getByTestId('distraction-free-toggle')).toBeVisible();
    }

    const scrollTo = (share: number) =>
      tools(page).evaluate((sheet, part) => {
        sheet.scrollTo(0, (sheet.scrollHeight - sheet.clientHeight) * part);
      }, share);
    await scrollTo(0.5);
    await page.screenshot({ path: 'evidence/phone-tools-middle.png' });
    await scrollTo(1);
    await page.screenshot({ path: 'evidence/phone-tools-end.png' });
    await expect(page.getByTestId('piece-tools-close')).toBeInViewport();
    await page.getByTestId('piece-tools-close').tap();
    await expect(tools(page)).toBeHidden();
    await page.screenshot({ path: 'evidence/phone-bar-versions.png' });
  });

  test('a finger scrolls, pinches and turns the score without drawing on it, and a pen or ✏️ Draw does draw', async ({
    page,
  }) => {
    const id = await createPiece(page, 'Finger Etude');
    const { glide, pen } = await touches(page);
    const scroller = page.getByTestId('score-scroller');
    const layer = page.getByTestId('annotation-layer-1');
    await expect(layer).toBeVisible();
    await expect(page.locator('.page canvas').first()).toBeVisible();
    const area = await boxOf(scroller);
    const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
    const at = (dx: number, dy: number) => ({ x: middle.x + dx, y: middle.y + dy });
    const scrolled = () => scroller.evaluate((el) => el.scrollTop);
    const start = await scrolled();
    await page.screenshot({ path: 'evidence/phone-score.png' });

    await glide([at(0, 120)], [at(0, -120)]);
    await expect.poll(scrolled).toBeGreaterThan(start + 60);
    await glide([at(0, -120)], [at(0, 180)]);
    await expect(layer).toHaveAttribute('data-items', '0');

    await page.touchscreen.tap(area.x + area.width - 20, middle.y);
    const topOf = async (sheet: string) =>
      (await boxOf(page.locator(`.page[data-page="${sheet}"]`))).y - area.y;
    await expect.poll(async () => Math.abs(await topOf('2'))).toBeLessThan(60);
    await page.touchscreen.tap(area.x + 20, middle.y);
    await expect.poll(async () => Math.abs(await topOf('1'))).toBeLessThan(60);

    const wide = async () => (await boxOf(page.locator('.page[data-page="1"]'))).width;
    const before = await wide();
    await glide([at(-40, 0), at(40, 0)], [at(-80, 0), at(80, 0)]);
    await expect.poll(wide).toBeGreaterThan(before * 1.6);
    await expect(layer).toHaveAttribute('data-items', '0');
    await glide([at(-80, 0), at(80, 0)], [at(-30, 0), at(30, 0)]);
    await expect.poll(wide).toBeLessThan(before * 1.2);

    await pen(at(-60, -60), at(60, -20));
    await expect(layer).toHaveAttribute('data-items', '1');

    await page.getByTestId('score-draw').tap();
    const still = await scrolled();
    await glide([at(-60, 40)], [at(60, 100)]);
    await expect(layer).toHaveAttribute('data-items', '2');
    expect(await scrolled()).toBe(still);
    await glide([at(-40, 0), at(40, 0)], [at(-60, 0), at(60, 0)]);
    await expect(layer).toHaveAttribute('data-items', '2');
    await page.getByTestId('score-draw-done').tap();
    await expect(page.getByTestId('score-draw-done')).toHaveCount(0);

    const kinds = (text: string) => (JSON.parse(text) as Doc).pages['1']?.map(({ kind }) => kind);
    const saved = await eventuallyInRemote(
      `pieces/${id}/annotations/finger-etude.pdf.json`,
      (text) => kinds(text)?.length === 2,
    );
    expect(kinds(saved)).toEqual(['stroke', 'stroke']);
  });
});

test.describe('on a tablet', () => {
  test.use({ viewport: TABLET, hasTouch: true, isMobile: true });

  test('every button and label in the tools has room for its words, in both languages', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await pieceWithScoreAndVersions(page, 'Roomy Tablet Etude');
    for (const spoken of LANGUAGES) {
      const [code] = spoken;
      await openEveryTool(page, id, spoken);
      expect(await crampedControls(page, TOOLS), code).toEqual([]);
      expect(await crampedControls(page, BAR), code).toEqual([]);
      expect(await rowsOfControls(page, HEAD), code).toBe(1);
    }
  });

  test('Both is stacked upright and side by side on its side, chords sound under two fingers, and a long press offers the loops', async ({
    page,
  }) => {
    await createPiece(page, 'Tablet Etude');
    await page.getByTestId('upload-music').setInputFiles(waltz);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
    await expect(page.locator('.page canvas').first()).toBeVisible();
    expect(await layoutOf(page)).toBe('tablet');
    await expect(view(page, 'split')).toHaveAttribute('aria-pressed', 'true');
    await settledBox(page);
    expect(await outsideTheWindow(page, PARTS)).toEqual([]);
    const score = page.locator('.score-area');
    const notes = page.locator('.playalong');
    expect((await boxOf(notes)).y).toBeGreaterThan((await boxOf(score)).y + 200);
    await page.screenshot({ path: 'evidence/tablet-both.png' });

    const { send } = await touches(page);
    const canvas = page.getByTestId('playalong-canvas');
    const keys = await boxOf(canvas);
    const low = { x: keys.x + 60, y: keys.y + keys.height - 12 };
    const high = { x: keys.x + keys.width - 14, y: low.y };
    const held = async () =>
      ((await canvas.getAttribute('data-played')) ?? '').split(' ').filter(Boolean).length;
    await send('touchStart', [low]);
    await send('touchStart', [low, high]);
    await expect.poll(held).toBe(2);
    await send('touchEnd', []);
    await expect.poll(held).toBe(0);

    const strip = await boxOf(page.getByTestId('playalong-bars'));
    await send('touchStart', [{ x: strip.x + 20, y: strip.y + 10 }]);
    await expect(page.getByTestId('loop-context-menu')).toBeVisible();
    await send('touchEnd', []);
    await expect(page.getByTestId('loop-context-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('loop-context-menu')).toHaveCount(0);

    await page.setViewportSize(TABLET_ON_ITS_SIDE);
    await settledBox(page);
    expect(await layoutOf(page)).toBe('tablet');
    expect((await boxOf(notes)).x).toBeGreaterThan((await boxOf(score)).x + 200);
    await page.getByTestId('piece-tools-button').tap();
    await expect(tools(page)).toBeVisible();
    expect(await outsideTheWindow(page, ['[data-testid="piece-tools"]', ...PARTS])).toEqual([]);
    await page.screenshot({ path: 'evidence/tablet-tools.png' });
  });
});
