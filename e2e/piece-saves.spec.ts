import { expect, test, type Page } from '@playwright/test';
import { createPiece } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

test('a failed save whose reload fails too keeps the piece page, and says the save failed', async ({
  page,
}) => {
  const id = await createPiece(page, 'Broken Save', { pdf: false });
  let broken = true;
  let refused = 0;
  await page.route(`**/api/pieces/${id}`, async (route) => {
    const method = route.request().method();
    if (broken && (method === 'PATCH' || method === 'GET')) {
      refused += 1;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"Server on fire"}',
      });
      return;
    }
    await route.continue();
  });

  await page.getByTestId('piece-pin').click();
  await expect.poll(() => refused).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(500);

  await expect(page.getByTestId('piece-title')).toBeVisible();
  await expect(page.getByText(strings.piece.sections.notes)).toBeVisible();
  await expect(page.locator('.piece-missing')).toHaveCount(0);
  await expect(page.getByTestId('sync-pill')).toHaveAttribute('data-tone', 'error');

  broken = false;
  await page.getByTestId('piece-pin').click();
  await expect(page.getByTestId('sync-pill')).not.toHaveAttribute('data-tone', 'error');
  await expect(page.getByTestId('piece-pin')).toHaveAttribute('aria-pressed', 'true');
});

const setlistMembers = async (page: Page) =>
  (
    (await (await page.request.get('/api/setlists')).json()) as {
      setlists: { pieceIds: string[] }[];
    }
  ).setlists[0]?.pieceIds;

test('ticking a setlist on the piece page adds only that piece and keeps what another device added', async ({
  page,
}) => {
  const first = await createPiece(page, 'Setlist One', { pdf: false });
  const second = await createPiece(page, 'Setlist Two', { pdf: false });
  const made = await page.request.put('/api/setlists', {
    data: { setlists: [{ id: 'warm-ups', name: 'Warm-ups', pieceIds: [] }] },
  });
  expect(made.ok()).toBe(true);

  await page.goto(`/piece/${second}`);
  await page.getByText(strings.piece.sections.tags).click();
  const tick = page.getByRole('checkbox', { name: 'Warm-ups' });
  await expect(tick).not.toBeChecked();

  const elsewhere = await page.request.put('/api/setlists', {
    data: { setlists: [{ id: 'warm-ups', name: 'Warm-ups', pieceIds: [first] }] },
  });
  expect(elsewhere.ok()).toBe(true);

  await tick.click();
  await expect(tick).toBeChecked();
  await expect.poll(() => setlistMembers(page)).toEqual([first, second]);
});

test('a refused setlist change puts the tick back and says so, and a later one works', async ({
  page,
}) => {
  const id = await createPiece(page, 'Setlist Refused', { pdf: false });
  const made = await page.request.put('/api/setlists', {
    data: { setlists: [{ id: 'gig', name: 'Gig', pieceIds: [] }] },
  });
  expect(made.ok()).toBe(true);

  await page.goto(`/piece/${id}`);
  await page.getByText(strings.piece.sections.tags).click();
  const tick = page.getByRole('checkbox', { name: 'Gig' });
  let refused = 0;
  await page.route('**/api/setlists**', async (route) => {
    if (route.request().method() === 'GET') {
      await route.continue();
      return;
    }
    refused += 1;
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: '{"error":"Server on fire"}',
    });
  });

  await tick.click();
  await expect.poll(() => refused).toBeGreaterThanOrEqual(1);
  await expect(tick).not.toBeChecked();
  await expect(page.getByTestId('setlist-status')).toContainText('❌');
  await expect(page.getByTestId('setlist-status')).toContainText('Server on fire');
  expect(await setlistMembers(page)).toEqual([]);

  await page.unroute('**/api/setlists**');
  await tick.click();
  await expect(tick).toBeChecked();
  await expect(page.getByTestId('setlist-status')).toContainText('✅');
  await expect.poll(() => setlistMembers(page)).toEqual([id]);
});
