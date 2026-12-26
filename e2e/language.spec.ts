import { makeMscx, PIANO_WALTZ, zipScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece, languageSaved, settledBox } from './support/helpers.ts';
import { strings as mandarin } from '../apps/web/src/strings/zh-hant-tw.ts';
import { strings as english } from '../apps/web/src/strings.ts';

const waltz = {
  name: 'Waltz.mscz',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
};

const html = (page: Page) => page.locator('html');
const navLink = (page: Page, href: string) => page.locator(`.nav a[href="${href}"]`);
const section = (page: Page, name: string) => page.locator('summary', { hasText: name });

const pageInView = (page: Page) =>
  page.getByTestId('score-scroller').evaluate((el) => {
    const middle = el.getBoundingClientRect().top + el.clientHeight / 2;
    const seen = [...el.querySelectorAll<HTMLElement>('.page')].find((sheet) => {
      const box = sheet.getBoundingClientRect();
      return box.top <= middle && box.bottom >= middle;
    });
    return seen?.dataset['page'] ?? null;
  });

test.afterEach(async ({ page }) => {
  const reset = await page.request.put('/api/resume', {
    data: { language: { code: 'en-GB', at: Date.now() } },
  });
  expect(reset.status()).toBe(200);
  await languageSaved(page, 'en-GB');
});

test('one press turns every page to Mandarin, it stays for the next visit, and another person keeps English', async ({
  page,
  browser,
}) => {
  const id = await createPiece(page, 'Lantern Etude');
  await page.evaluate(() => {
    document.body.dataset['sameVisit'] = 'yes';
  });
  await page.getByTestId('language-zh').click();
  await expect(html(page)).toHaveAttribute('lang', 'zh-Hant-TW');
  await expect(page.getByTestId('language-zh')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('language-en')).toHaveAttribute('aria-pressed', 'false');
  await expect(section(page, mandarin.piece.sections.notes)).toBeVisible();
  await expect(page.getByTestId('piece-title')).toHaveText('Lantern Etude');

  await section(page, mandarin.piece.sections.files).click();
  const asked = page.waitForEvent('dialog');
  const pressed = page.getByRole('button', { name: mandarin.piece.deletePiece }).click();
  const dialog = await asked;
  expect(dialog.message()).toBe(mandarin.piece.deleteConfirm('Lantern Etude', true));
  await dialog.dismiss();
  await pressed;

  await navLink(page, '/').click();
  await expect(page.getByRole('heading', { name: mandarin.library.title })).toBeVisible();
  await navLink(page, '/tools').click();
  await expect(page.getByRole('heading', { name: mandarin.tools.title })).toBeVisible();
  await navLink(page, '/log').click();
  await expect(page.getByRole('heading', { name: mandarin.common.practiceLog })).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-same-visit', 'yes');
  await languageSaved(page, 'zh-Hant-TW');

  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { navSeen: string[] }).navSeen = seen;
    new MutationObserver(() => {
      const text = document.querySelector('.nav')?.textContent;
      if (text && !seen.includes(text)) seen.push(text);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: mandarin.common.practiceLog })).toBeVisible();
  const navSeen = await page.evaluate(() => (window as unknown as { navSeen: string[] }).navSeen);
  const { nav, common } = mandarin;
  expect(navSeen).toEqual([`${nav.library}${common.practiceLog}${nav.tools}`]);

  const laptop = await browser.newContext();
  const other = await laptop.newPage();
  await other.goto(`/piece/${id}`);
  await expect(section(other, mandarin.piece.sections.notes)).toBeVisible();
  await laptop.close();

  const partner = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const theirs = await partner.newPage();
  await theirs.goto(`/piece/${id}`);
  await expect(section(theirs, english.piece.sections.notes)).toBeVisible();
  await expect(html(theirs)).toHaveAttribute('lang', 'en-GB');
  await partner.close();

  await page.getByTestId('language-en').click();
  await expect(page.getByRole('heading', { name: english.common.practiceLog })).toBeVisible();
  await languageSaved(page, 'en-GB');
});

test('a switch keeps the page you are on, a stroke, half-typed notes, the music and the timer going', async ({
  page,
}) => {
  await createPiece(page, 'Steady Etude');
  await page.getByTestId('upload-music').setInputFiles(waltz);
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toBeVisible();
  const layer = page.getByTestId('annotation-layer-1');
  await expect(layer).toBeVisible();
  await settledBox(page);
  const sheet = await layer.boundingBox();
  if (!sheet) throw new Error('no page to draw on');
  await page.mouse.move(sheet.x + 60, sheet.y + 80);
  await page.mouse.down();
  await page.mouse.move(sheet.x + 160, sheet.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect(layer).toHaveAttribute('data-items', '1');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => pageInView(page)).toBe('2');

  await page.getByTestId('practice-start').click();
  await section(page, english.piece.sections.notes).click();
  await page.getByTestId('piece-notes').pressSequentially('Slow in bar 3, left ha');
  const practised = async () => {
    const clock = await page.getByTestId('practice-clock').innerText();
    const [minutes = '', seconds = ''] = clock.split(':');
    return Number(minutes) * 60 + Number(seconds);
  };
  await expect.poll(practised).toBeGreaterThan(0);
  await page.getByTestId('playalong-play').click();
  const position = async () => Number(await canvas.getAttribute('data-position'));
  await expect.poll(position).toBeGreaterThan(0.2);
  for (const kept of [canvas, layer, page.getByTestId('piece-notes')])
    await kept.evaluate((el) => {
      el.dataset['kept'] = 'yes';
    });
  const heardBefore = await position();
  const practisedBefore = await practised();

  await page.getByTestId('language-zh').click();
  expect(await position()).toBeGreaterThanOrEqual(heardBefore);
  expect(await practised()).toBeGreaterThanOrEqual(practisedBefore);
  await expect(page.getByTestId('playalong-play')).toHaveText(mandarin.common.pause);
  await expect(page.getByTestId('practice-start')).toHaveText(mandarin.common.pause);
  for (const kept of [canvas, layer, page.getByTestId('piece-notes')])
    await expect(kept).toHaveAttribute('data-kept', 'yes');
  await expect(layer).toHaveAttribute('data-items', '1');
  await expect(page.getByTestId('piece-notes')).toHaveValue('Slow in bar 3, left ha');
  await expect.poll(position).toBeGreaterThan(heardBefore);
  await expect.poll(practised).toBeGreaterThan(practisedBefore);
  await expect.poll(() => pageInView(page)).toBe('2');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-position')).toContainText('小節');
  await page.getByTestId('language-en').click();
  await expect(page.getByTestId('playalong-position')).toContainText('Bar');
});

async function spilledText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const spilled: string[] = [];
    const boxes = document.querySelectorAll<HTMLElement>(
      'button, .btn, .nav-link, .sync-pill, label, summary, h1, h2, h3',
    );
    for (const box of boxes) {
      if (!box.checkVisibility({ visibilityProperty: true })) continue;
      const edge = box.getBoundingClientRect();
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode;
        if (text.parentElement?.closest('.visually-hidden, select, textarea')) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        const out = [...range.getClientRects()].some(
          (line) => line.width > 0 && (line.left < edge.left - 1 || line.right > edge.right + 1),
        );
        if (out) spilled.push(`${box.tagName} ${box.className}: ${text.textContent ?? ''}`);
      }
    }
    return spilled;
  });
}

const HEADER = ['.language-switch', '.nav', '.topbar-sponsor'];
const PHONE_PIECE = ['.piece-head a', '[data-testid="piece-title"]', '[data-testid="piece-bar"]'];

for (const { size, onPiece, both } of [
  { size: { width: 1440, height: 900 }, onPiece: HEADER, both: true },
  { size: { width: 390, height: 844 }, onPiece: PHONE_PIECE, both: false },
]) {
  test(`every page fits in both languages at ${String(size.width)} pixels wide`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await createPiece(page, `Fitting Etude ${String(size.width)}`);
    await page.getByTestId('upload-music').setInputFiles(waltz);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
    await page.setViewportSize(size);

    for (const [code, testId] of [
      ['en-GB', 'language-en'],
      ['zh-Hant-TW', 'language-zh'],
    ] as const) {
      const check = async (name: string, parts = HEADER) => {
        for (const part of parts) {
          const box = await page.locator(part).boundingBox();
          const where = `${name} ${part}`;
          expect(box, where).not.toBeNull();
          expect(box?.x ?? -1, where).toBeGreaterThanOrEqual(0);
          expect(box?.y ?? -1, where).toBeGreaterThanOrEqual(0);
          expect((box?.x ?? 0) + (box?.width ?? 0), where).toBeLessThanOrEqual(size.width);
        }
        expect(await spilledText(page), `${code} ${name}`).toEqual([]);
      };
      const checkAndShow = async (name: string, parts = HEADER) => {
        await check(name, parts);
        await page.screenshot({
          path: `evidence/${testId}-${String(size.width)}-${name}.png`,
        });
      };

      await page.goto('/tools');
      await page.getByTestId(testId).click();
      await expect(html(page)).toHaveAttribute('lang', code);
      await page.locator('.topbar').screenshot({
        path: `evidence/${testId}-${String(size.width)}-header.png`,
      });
      await page.goto(`/piece/${id}`);
      await expect(page.getByTestId('playalong-canvas')).toBeVisible();
      if (both) {
        await checkAndShow('piece-both', onPiece);
        await page.locator('[data-piece-view="notes"]').click();
        await check('piece-notes', onPiece);
      } else {
        await expect(page.locator('[data-piece-view="split"]')).toHaveCount(0);
        await expect(page.locator('[data-piece-view="notes"]')).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await checkAndShow('piece-notes', onPiece);
        await page.getByTestId('piece-tools-button').click();
        await expect(page.getByTestId('piece-tools')).toBeVisible();
        await check('piece-tools', [...onPiece, '[data-testid="piece-tools"]']);
        await page.getByTestId('piece-tools-button').click();
        await expect(page.getByTestId('piece-tools')).toBeHidden();
      }
      await page.locator('[data-piece-view="score"]').click();
      const sheet = page.locator('.page[data-page="1"]');
      await expect(sheet).toBeVisible();
      await checkAndShow('piece-score', onPiece);

      const sheetTop = async () => (await sheet.boundingBox())?.y;
      const before = await sheetTop();
      expect(before).toBeDefined();
      await page.keyboard.press('m');
      await expect(page.locator('.mini-metro:visible')).toHaveCount(1);
      expect(await sheetTop()).toBe(before);
      await page.keyboard.press('m');
      await expect(page.locator('.mini-metro')).toHaveCount(0);
      expect(await sheetTop()).toBe(before);

      if (both) {
        await page.locator('[data-piece-view="split"]').click();
        await navLink(page, '/').click();
      } else {
        await page.locator('[data-piece-view="notes"]').click();
        await page.locator('.piece-head a').click();
      }
      await expect(page.getByTestId('new-piece')).toBeVisible();
      await checkAndShow('library');
      await page.getByTestId('new-piece').click();
      await expect(page.getByTestId('new-piece-dialog')).toBeVisible();
      await checkAndShow('new-piece');
      await page.keyboard.press('Escape');
      await navLink(page, '/log').click();
      await expect(page.getByTestId('streak')).toBeVisible();
      await check('log');
      await navLink(page, '/tools').click();
      await expect(page.getByTestId('library-card')).toBeVisible();
      await checkAndShow('tools');
    }
  });
}
