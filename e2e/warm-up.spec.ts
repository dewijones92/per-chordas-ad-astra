import { expect, test } from '@playwright/test';
import { createPiece, onlyTheseInToday, openLibrary } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a piece tagged warm-up leads Practise today with its marker, and opens the timed session', async ({
  page,
}) => {
  const warm = await createPiece(page, 'Warm Scales Zed', {
    tags: 'Warm-Up, technique',
    pdf: false,
  });
  const pinned = await createPiece(page, 'Warm Pinned Alpha', { pdf: false });
  const saved = await page.request.patch(`/api/pieces/${pinned}`, { data: { pinned: true } });
  expect(saved.status()).toBe(200);

  await onlyTheseInToday(page, [warm, pinned]);
  await openLibrary(page);
  const items = page.getByTestId('today-item');
  await expect(items).toHaveCount(2);
  const ranked = items.filter({ hasText: 'Warm Pinned Alpha' });
  await expect(ranked).toHaveCount(1);
  await expect(items.first()).toContainText('Warm Scales Zed');
  await expect(items.first().getByTestId('today-warmup')).toHaveText(
    strings.library.today.warmUpMarker,
  );
  await expect(ranked.getByTestId('today-warmup')).toHaveCount(0);

  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${warm}$`));
  await expect(page.getByTestId('session-item')).toContainText('1 of 2');
  await expect(page.getByTestId('session-item')).toContainText('Warm Scales Zed');
  await page.getByTestId('session-end').click();
  await page.getByTestId('session-close').click();

  await page.request.delete(`/api/pieces/${warm}`);
  await page.request.delete(`/api/pieces/${pinned}`);
});
