import { expect, test, type Page } from '@playwright/test';
import { createPiece } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const notesBox = (page: Page) => page.getByTestId('piece-notes');

const storedNotes = async (page: Page, id: string) =>
  ((await (await page.request.get(`/api/pieces/${id}`)).json()) as { notes: string }).notes;

async function openNotes(page: Page): Promise<void> {
  if (!(await notesBox(page).isVisible()))
    await page.getByText(strings.piece.sections.notes, { exact: true }).click();
  await expect(notesBox(page)).toBeVisible();
}

const patchAnswer = (page: Page, id: string) =>
  page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/pieces/${id}`,
  );

test('notes typed in a tab that is out of date are refused, and neither version is lost', async ({
  page,
}) => {
  const id = await createPiece(page, 'Two Tabs');
  const other = await page.context().newPage();
  await other.goto(`/piece/${id}`);
  await openNotes(page);
  await openNotes(other);

  await notesBox(page).fill('Left hand first');
  await expect.poll(() => storedNotes(page, id)).toBe('Left hand first');

  const answer = patchAnswer(other, id);
  await notesBox(other).fill('Slower at bar 9');
  expect((await answer).status()).toBe(409);
  expect(await storedNotes(page, id)).toBe('Left hand first');
  await expect(notesBox(other)).toHaveValue('Slower at bar 9');
  await other.close();
});
