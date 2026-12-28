import { expect, test, type Page } from '@playwright/test';
import { createPiece, openLibrary } from './support/helpers.ts';
import { outsideTheWindow } from './support/touch.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const TOP = 'Guitar to piano';
const DEEP = `${TOP}/Tárrega`;
const ABOUT = 'A slow dance with a bright middle';

const card = (page: Page, title: string) =>
  page.getByTestId('piece-card').filter({ hasText: title });
const folderCard = (page: Page, name: string) =>
  page
    .getByTestId('folder-card')
    .filter({ has: page.getByText(strings.library.folder(name), { exact: true }) });
const trail = (page: Page) => page.getByTestId('folder-trail');
const addressOf = (page: Page) => decodeURIComponent(new URL(page.url()).pathname);

const made: string[] = [];

async function pieceIn(
  page: Page,
  title: string,
  folder: string | null,
  pdf = false,
): Promise<string> {
  const id = await createPiece(page, title, { pdf });
  made.push(id);
  if (folder !== null) {
    const saved = await page.request.patch(`/api/pieces/${id}`, { data: { folder } });
    expect(saved.status()).toBe(200);
  }
  return id;
}

const stored = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
    folder?: string;
    about?: string;
  };

test.afterEach(async ({ page }) => {
  for (const id of made.splice(0)) await page.request.delete(`/api/pieces/${id}`);
});

test('folders open, go deeper and lead back, and a reload stays inside', async ({ page }) => {
  await pieceIn(page, 'Loose Leaf', null);
  await pieceIn(page, 'Foldered Study', TOP);
  await pieceIn(page, 'Foldered Capricho', DEEP);

  await openLibrary(page);
  await expect(folderCard(page, TOP)).toContainText(strings.library.folderPieces(2));
  await expect(card(page, 'Loose Leaf')).toBeVisible();
  await expect(card(page, 'Foldered Study')).toHaveCount(0);
  await page.screenshot({ path: 'evidence/library-folders.png' });

  await folderCard(page, TOP).click();
  await expect.poll(() => addressOf(page)).toBe(`/folder/${TOP}`);
  await expect(card(page, 'Foldered Study')).toBeVisible();
  await expect(card(page, 'Foldered Capricho')).toHaveCount(0);
  await expect(card(page, 'Loose Leaf')).toHaveCount(0);

  await folderCard(page, 'Tárrega').click();
  await expect(card(page, 'Foldered Capricho')).toBeVisible();
  await page.reload();
  await expect(card(page, 'Foldered Capricho')).toBeVisible();
  expect(addressOf(page)).toBe(`/folder/${DEEP}`);
  await expect(page.getByTestId('piece-card')).toHaveCount(1);
  await expect(trail(page).locator('[aria-current="page"]')).toHaveText('Tárrega');
  await page.screenshot({ path: 'evidence/library-inside-a-folder.png' });

  await page.goBack();
  await expect(card(page, 'Foldered Study')).toBeVisible();
  await trail(page).getByRole('link', { name: strings.library.allFolders }).click();
  await expect(card(page, 'Loose Leaf')).toBeVisible();
  await expect(trail(page)).toHaveCount(0);
});

test('a search looks in every folder, finds a folder by its name, and says where each piece is', async ({
  page,
}) => {
  await pieceIn(page, 'Hidden Prelude', DEEP);
  const plain = await pieceIn(page, 'Open Prelude', null);
  await page.request.patch(`/api/pieces/${plain}`, { data: { about: 'Sounds like marmalade' } });

  await openLibrary(page);
  const search = page.getByLabel(tips.library.searchLabel);
  await search.fill('prelude');
  await expect(folderCard(page, TOP)).toHaveCount(0);
  await expect(card(page, 'Hidden Prelude').getByTestId('piece-folder')).toHaveText(
    strings.library.folder(DEEP),
  );
  await expect(card(page, 'Open Prelude')).toBeVisible();
  await expect(card(page, 'Open Prelude').getByTestId('piece-folder')).toHaveCount(0);

  await search.fill('guitar to piano');
  await expect(card(page, 'Hidden Prelude')).toBeVisible();
  await search.fill('marmalade');
  await expect(card(page, 'Open Prelude')).toBeVisible();
  await expect(card(page, 'Hidden Prelude')).toHaveCount(0);
});

test('a piece is put in a folder and described on its own page, and the score stays where it is', async ({
  page,
}) => {
  await pieceIn(page, 'Folder Neighbour', TOP);
  const id = await pieceIn(page, 'Folder Mover', null, true);
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await page.getByTestId('dock-tags').locator('summary').click();
  const scoreBox = () => page.locator('.score-frame').boundingBox();
  const before = await scoreBox();

  const picks = page.getByTestId('folder-pick');
  await picks.filter({ hasText: strings.library.folder(TOP) }).click();
  await expect.poll(async () => (await stored(page, id)).folder).toBe(TOP);
  const box = page.getByTestId('piece-folder-input');
  await box.fill('one/two/three/four');
  await expect(page.getByTestId('piece-folder-status')).toHaveText(
    strings.piece.folderInvalid(3, 60),
  );
  expect((await stored(page, id)).folder).toBe(TOP);
  await box.fill(DEEP);
  await expect.poll(async () => (await stored(page, id)).folder).toBe(DEEP);

  await page.getByTestId('piece-about').fill(ABOUT);
  await expect.poll(async () => (await stored(page, id)).about).toBe(ABOUT);
  await page.getByTestId('piece-about-shown').locator('summary').click();
  await expect(page.getByTestId('piece-about-text')).toHaveText(ABOUT);
  expect(await scoreBox()).toEqual(before);
  await page.screenshot({ path: 'evidence/piece-folder-and-about.png' });
  await page.getByTestId('piece-about-shown').locator('summary').click();

  await page.locator('.piece-head').getByRole('link', { name: strings.piece.library }).click();
  await expect(card(page, 'Folder Mover')).toBeVisible();
  expect(addressOf(page)).toBe(`/folder/${DEEP}`);

  await card(page, 'Folder Mover').getByRole('link').click();
  await page.getByTestId('dock-tags').locator('summary').click();
  await page.getByTestId('folder-clear').click();
  await expect.poll(async () => (await stored(page, id)).folder).toBeUndefined();
  expect((await stored(page, id)).about).toBe(ABOUT);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('folders fit the screen, and open with a tap', async ({ page }) => {
    await pieceIn(page, 'Pocket Capricho', DEEP);
    await openLibrary(page);
    await folderCard(page, TOP).tap();
    await folderCard(page, 'Tárrega').tap();
    await expect(card(page, 'Pocket Capricho')).toBeVisible();
    await card(page, 'Pocket Capricho').scrollIntoViewIfNeeded();
    expect(await outsideTheWindow(page, ['[data-testid="piece-card"]'])).toEqual([]);
    await page.screenshot({ path: 'evidence/phone-folder.png' });
  });
});
