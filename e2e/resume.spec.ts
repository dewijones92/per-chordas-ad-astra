import { expect, test } from '@playwright/test';
import { createPiece, openLibrary, toneFile } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

test('reopening the app returns to the piece, page, timer and looper speed you left', async ({
  page,
}) => {
  const id = await createPiece(page, 'Resume Study');
  await page.getByTestId('upload-track').setInputFiles(toneFile('Groove.wav'));
  await expect(page.getByTestId('looper-audio')).toHaveCount(1);
  await page.getByTestId('looper-rate').selectOption('0.7');

  await expect(page.locator('.page')).toHaveCount(3);
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => page.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(300);
  const scrolled = await page.getByTestId('score-scroller').evaluate((el) => el.scrollTop);

  await page.getByTestId('practice-start').click();
  await page.waitForTimeout(1300);
  await page.waitForTimeout(400);

  await page.goto('/');
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.locator('.page')).toHaveCount(3);
  await expect
    .poll(() => page.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(scrolled - 40);
  await expect(page.getByTestId('practice-clock')).not.toHaveText('0:00');
  await expect(page.getByTestId('practice-start')).toHaveText(/Resume/);
  await expect(page.getByTestId('looper-rate')).toHaveValue('0.7');
});

test('leaving from the library reopens the library', async ({ page }) => {
  await createPiece(page, 'Somewhere Else', { pdf: false });
  await page.getByRole('link', { name: 'Library' }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('another device opens where this one left off', async ({ browser, page }) => {
  const id = await createPiece(page, 'Two Devices');
  await expect(page.locator('.page')).toHaveCount(3);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => page.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(900);
  const key = `${id}/${id}.pdf`;
  await expect
    .poll(
      async () => {
        const local = await page.evaluate(
          (k) =>
            (
              JSON.parse(localStorage.getItem('pcaa.resume.v2') ?? '{}') as {
                scores?: Record<string, unknown>;
              }
            ).scores?.[k],
          key,
        );
        const server = (
          (await (await page.request.get('/api/resume')).json()) as {
            scores: Record<string, unknown>;
          }
        ).scores[key];
        return local !== undefined && JSON.stringify(local) === JSON.stringify(server)
          ? (server as { page: number }).page
          : null;
      },
      { timeout: 8000 },
    )
    .toBe(3);

  const phone = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const other = await phone.newPage();
  await other.goto('/');
  await expect(other).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(other.locator('.page')).toHaveCount(3);
  await expect
    .poll(() => other.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(900);
  await phone.close();
});

test('a stale tab opening a piece takes the newer position instead of overwriting it', async ({
  browser,
  page,
}) => {
  const id = await createPiece(page, 'Stale Tab');
  await expect(page.locator('.page')).toHaveCount(3);
  const laptop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const stale = await laptop.newPage();
  await stale.goto(`/piece/${id}`);
  await expect(stale.locator('.page')).toHaveCount(3);
  await stale.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true }).click();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const key = `${id}/${id}.pdf`;
  const serverPage = async () =>
    (
      (await (await page.request.get('/api/resume')).json()) as {
        scores: Record<string, { page: number }>;
      }
    ).scores[key]?.page;
  await expect.poll(serverPage, { timeout: 8000 }).toBe(3);

  await stale.locator(`a.piece-link[href="/piece/${id}"]`).click();
  await expect(stale.locator('.page')).toHaveCount(3);
  await expect
    .poll(() => stale.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 5000,
    })
    .toBeGreaterThan(900);
  await stale.waitForTimeout(2000);
  expect(await serverPage()).toBe(3);
  await laptop.close();
});

test('a deleted piece leaves no place behind, and a tab that reopens it lands in the library', async ({
  page,
}) => {
  const id = await createPiece(page, 'Doomed Study', { pdf: false });
  const serverOpened = async () =>
    Object.keys(
      (
        (await (await page.request.get('/api/resume')).json()) as {
          opened: Record<string, unknown>;
        }
      ).opened,
    );
  await expect.poll(serverOpened, { timeout: 8000 }).toContain(id);

  await page.getByText(strings.piece.sections.files).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: strings.piece.deletePiece }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(serverOpened, { timeout: 8000 }).not.toContain(id);
  await page.waitForTimeout(2500);
  expect(await serverOpened()).not.toContain(id);

  const old = Date.now() + 60_000;
  const pushed = await page.request.put('/api/resume', {
    data: { lastPath: { path: `/piece/${id}`, at: old }, opened: { [id]: { at: old } } },
  });
  expect(pushed.status()).toBe(200);
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect.poll(serverOpened, { timeout: 8000 }).not.toContain(id);
});

test('a new piece with a deleted one’s name starts clean, even on a browser that never saw the deletion', async ({
  browser,
  page,
}) => {
  const id = await createPiece(page, 'Second Life');
  const zoomed = async () => {
    const state = (await (await page.request.get('/api/resume')).json()) as {
      zoom: Record<string, unknown>;
    };
    return Object.keys(state.zoom).filter((key) => key.startsWith(`${id}/`));
  };

  const phone = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const other = await phone.newPage();
  await other.goto(`/piece/${id}`);
  await expect(other.locator('.page')).toHaveCount(3);
  await other.keyboard.press('Control+Equal');
  await other.keyboard.press('Control+Equal');
  await expect(other.getByTestId('zoom-level')).toHaveText('120%');
  await expect.poll(zoomed, { timeout: 8000 }).toHaveLength(1);
  await openLibrary(other);

  expect((await page.request.delete(`/api/pieces/${id}`)).status()).toBe(204);
  expect(await zoomed()).toEqual([]);
  expect(await createPiece(page, 'Second Life')).toBe(id);

  const pushed = other.waitForResponse(
    (r) => r.url().endsWith('/api/resume') && r.request().method() === 'PUT',
  );
  await other
    .locator('.nav')
    .getByRole('link', { name: strings.common.practiceLog, exact: true })
    .click();
  expect((await pushed).status()).toBe(200);
  expect(await zoomed()).toEqual([]);

  await other.goto(`/piece/${id}`);
  await expect(other.locator('.page')).toHaveCount(3);
  await expect(other.getByTestId('zoom-level')).toHaveText('100%');
  await phone.close();
});

test('what the looper and the timer hold at the moment the page closes reaches the server', async ({
  page,
}) => {
  const opened: Record<string, { at: number }> = {};
  for (let i = 0; i < 2500; i += 1)
    opened[`old-piece-${String(i)}`] = { at: 1_700_000_000_000 + i };
  const seeded = await page.request.put('/api/resume', { data: { opened } });
  expect(seeded.ok()).toBe(true);
  const id = await createPiece(page, 'Closing Time', { pdf: false });
  await page.getByTestId('upload-track').setInputFiles(toneFile('Groove.wav'));
  await expect(page.getByTestId('looper-audio')).toHaveCount(1);
  await expect(page.getByTestId('looper-time')).not.toContainText('/ 0:00.0');
  const held = async () => {
    const state = (await (await page.request.get('/api/resume')).json()) as {
      loopers: Record<string, { positionSec: number }>;
      timers: Record<string, { accumulatedMs: number }>;
    };
    return {
      positionSec: state.loopers[id]?.positionSec ?? 0,
      accumulatedMs: state.timers[id]?.accumulatedMs ?? 0,
    };
  };

  await page.getByTestId('looper-rate').selectOption('0.75');
  await page.getByTestId('practice-start').click();
  await page.getByTestId('looper-play').click();
  await expect
    .poll(() => page.getByTestId('looper-audio').evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(0.8);

  await page.goto('about:blank');

  await expect.poll(async () => (await held()).positionSec, { timeout: 8000 }).toBeGreaterThan(0.5);
  expect((await held()).accumulatedMs).toBeGreaterThanOrEqual(1000);
});
