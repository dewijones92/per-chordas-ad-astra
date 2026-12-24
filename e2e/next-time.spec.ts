import { expect, test, type Page } from '@playwright/test';
import { createPiece, onlyTheseInToday, openLibrary } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const heldOnServer = (page: Page, key: string) => async (): Promise<string> => {
  const res = await page.request.get('/api/resume');
  const state = (await res.json()) as { nextTime?: Record<string, { text: string }> };
  return state.nextTime?.[key]?.text ?? '';
};

async function pinnedPiece(page: Page, title: string): Promise<string> {
  const id = await createPiece(page, title, { pdf: false });
  const saved = await page.request.patch(`/api/pieces/${id}`, { data: { pinned: true } });
  expect(saved.status()).toBe(200);
  return id;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a next-time note written at Time’s up shows in Practise today and on the piece page until the item is finished again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install();
  const id = await pinnedPiece(page, 'Note Etude');
  const key = `piece/${id}`;
  const note = 'left hand softer in the middle';
  const mine = page.getByTestId('today-item').filter({ hasText: 'Note Etude' });

  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  await expect(mine).toHaveCount(1);
  await expect(page.getByTestId('session-minutes')).toHaveValue('5');
  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.getByTestId('session-note')).toHaveCount(0);
  await page.clock.fastForward('05:05');
  await expect(page.getByTestId('session-card')).toHaveAttribute('data-phase', 'timeUp');
  await page.getByTestId('session-note').fill(note);
  await page.getByTestId('session-next').click();
  await expect(page.getByTestId('session-summary')).toContainText('1 of 1 items');
  await expect(page.getByTestId('session-summary-note')).toHaveValue(note);
  await page.getByTestId('session-close').click();

  await openLibrary(page);
  await expect(mine.getByTestId('today-note')).toHaveText(strings.library.today.note(note));
  await expect.poll(heldOnServer(page, key), { timeout: 15_000 }).toBe(note);
  await mine.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.getByTestId('next-time-note')).toContainText(note);

  await openLibrary(page);
  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await page.getByTestId('session-next').click();
  await expect(page.getByTestId('session-summary')).toContainText('1 of 1 items');
  await page.getByTestId('session-close').click();

  await openLibrary(page);
  await expect(mine).toHaveCount(1);
  await expect(mine.getByTestId('today-note')).toHaveCount(0);
  await mine.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.getByTestId('next-time-note')).toHaveCount(0);
  await expect.poll(heldOnServer(page, key), { timeout: 15_000 }).toBe('');
  await page.request.delete(`/api/pieces/${id}`);
});

test('a note written on the summary is saved, and emptying it removes it again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const id = await pinnedPiece(page, 'Summary Etude');
  const key = `piece/${id}`;
  const note = 'bow closer to the bridge';
  const mine = page.getByTestId('today-item').filter({ hasText: 'Summary Etude' });

  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  await expect(mine).toHaveCount(1);
  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await page.getByTestId('session-next').click();
  await expect(page.getByTestId('session-summary')).toContainText('1 of 1 items');
  await page.getByTestId('session-summary-note').fill(note);
  await page.getByTestId('session-summary-save').click();
  await expect(page.getByTestId('session-summary-status')).toHaveText(
    strings.session.noteSaved('Summary Etude'),
  );
  await expect.poll(heldOnServer(page, key), { timeout: 15_000 }).toBe(note);

  await page.getByTestId('session-summary-note').fill('');
  await page.getByTestId('session-summary-save').click();
  await expect(page.getByTestId('session-summary-status')).toHaveText(
    strings.session.noteCleared('Summary Etude'),
  );
  await expect.poll(heldOnServer(page, key), { timeout: 15_000 }).toBe('');
  await page.getByTestId('session-close').click();

  await openLibrary(page);
  await expect(mine).toHaveCount(1);
  await expect(mine.getByTestId('today-note')).toHaveCount(0);
  await page.request.delete(`/api/pieces/${id}`);
});
