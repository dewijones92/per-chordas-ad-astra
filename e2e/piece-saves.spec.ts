import { expect, test } from '@playwright/test';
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
