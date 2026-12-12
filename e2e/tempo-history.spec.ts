import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const NAME = 'Bars 17-32';
const BIT = { id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0 };

async function hardSpot(page: Page, title: string): Promise<{ id: string; route: string }> {
  const id = await createPiece(page, title);
  await expect(page.locator('.page')).toHaveCount(3);
  const file = `${title.toLowerCase().replace(/ /g, '-')}.pdf`;
  const made = await page.request.post(`/api/pieces/${id}/bookmarks`, {
    data: { id: 'm1', name: NAME, score: file, page: 2, y: 10 },
  });
  expect(made.status()).toBe(200);
  const route = `/api/pieces/${id}/bookmarks/m1`;
  expect((await page.request.put(`${route}/target`, { data: { targetBpm: 100 } })).status()).toBe(
    200,
  );
  return { id, route };
}

const raise = async (page: Page, route: string, bpm: number) => {
  const res = await page.request.put(`${route}/best`, { data: { bpm } });
  expect(res.status()).toBe(200);
};

const points = (page: Page) => page.getByTestId('bpm-point');

test('every new best of a hard spot is logged, and History shows the best of each day, without moving the score', async ({
  page,
}) => {
  const { id, route } = await hardSpot(page, 'History Etude');
  await raise(page, route, 60);
  await raise(page, route, 80);
  await page.reload();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 80, 100));
  await expect(page.locator('.page').first()).toBeVisible();

  const measure = async () => ({
    page: (await page.locator('.page').first().boundingBox())?.height ?? -1,
    bar: (await page.locator('.jump-bar').boundingBox())?.height ?? -1,
    frame: (await page.locator('.score-frame').boundingBox())?.height ?? -1,
  });
  const before = await measure();
  expect(before.page).toBeGreaterThan(0);

  const spot = page.getByTestId('hard-spot');
  await spot.getByTestId('history-toggle').click();

  const popover = page.getByTestId('history-popover');
  await expect(popover).toBeVisible();
  await expect(popover.getByTestId('history-summary')).toHaveText(strings.history.summary(2, 1));
  await expect(points(page)).toHaveCount(1);
  await expect(points(page).first()).toHaveAttribute('data-value', '80');
  await expect(popover).toContainText(strings.practiceChart.target(100));
  expect(await measure()).toEqual(before);

  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  expect(await measure()).toEqual(before);

  const sessions = await page.request.get(`/api/sessions?pieceId=${id}`);
  expect(await sessions.json()).toEqual([]);
  const bests = (await (await page.request.get(`/api/bests?pieceId=${id}`)).json()) as {
    bpm: number;
    key: string;
  }[];
  expect(bests.map((b) => b.bpm)).toEqual([60, 80]);
});

test('a best recorded on the screen with 📈 I managed… is added to the history, and a slower one is not', async ({
  page,
}) => {
  const { id, route } = await hardSpot(page, 'History Screen');
  await raise(page, route, 70);
  await page.reload();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 70, 100));

  page.once('dialog', (d) => void d.accept('90'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 90, 100));
  page.once('dialog', (d) => void d.accept('75'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-status')).toHaveText(strings.piece.spotNotFaster(NAME, 90));

  await page.getByTestId('history-toggle').click();
  await expect(page.getByTestId('history-summary')).toHaveText(strings.history.summary(2, 1));
  await expect(points(page).first()).toHaveAttribute('data-value', '90');
  const sessions = await page.request.get(`/api/sessions?pieceId=${id}`);
  expect(await sessions.json()).toEqual([]);
});

test('a spot with no new best says so, and a second person sees only their own history', async ({
  page,
  browser,
}) => {
  const { id, route } = await hardSpot(page, 'History Duo');
  await page.reload();
  await page.getByTestId('history-toggle').click();
  await expect(page.getByTestId('history-empty')).toHaveText(strings.history.empty);
  await page.keyboard.press('Escape');
  await raise(page, route, 80);

  const hers = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const wife = await hers.newPage();
  await wife.goto(`/piece/${id}`);
  await wife.getByTestId('history-toggle').click();
  await expect(wife.getByTestId('history-empty')).toHaveText(strings.history.empty);
  expect(
    (await wife.request.put(`${route}/best`, { data: { bpm: 45 } })).status(),
  ).toBe(200);
  await wife.keyboard.press('Escape');
  await wife.getByTestId('history-toggle').click();
  await expect(wife.getByTestId('history-summary')).toHaveText(strings.history.summary(1, 1));
  await expect(wife.getByTestId('bpm-point').first()).toHaveAttribute('data-value', '45');
  await hers.close();

  await page.reload();
  await page.getByTestId('history-toggle').click();
  await expect(page.getByTestId('history-summary')).toHaveText(strings.history.summary(1, 1));
  await expect(points(page).first()).toHaveAttribute('data-value', '80');
});

test('a hard bit’s history is in its chip row, in percent of speed, without resizing the row', async ({
  page,
}) => {
  const id = await createPiece(page, 'History Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'History Waltz.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const piece = (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
    music: { file: string }[];
  };
  const file = piece.music[0]?.file ?? '';
  const saved = await page.request.put(`/api/pieces/${id}/hard-bits/${file}`, { data: [BIT] });
  expect(saved.status()).toBe(200);
  for (const bestSpeed of [0.65, 0.8]) {
    const res = await page.request.put(`/api/pieces/${id}/hard-bits/${file}/${BIT.id}/best`, {
      data: { bestSpeed },
    });
    expect(res.status()).toBe(200);
  }
  await page.reload();
  const row = page.getByTestId('hard-bits');
  await expect(row.getByTestId('hard-bit-best')).toBeVisible();

  const before = (await row.boundingBox())?.height ?? -1;
  await row.getByTestId('history-toggle').click();

  const popover = page.getByTestId('history-popover');
  await expect(popover.getByTestId('history-summary')).toHaveText(strings.history.summary(2, 1));
  await expect(points(page)).toHaveCount(1);
  await expect(points(page).first()).toHaveAttribute('data-value', '80');
  expect((await row.boundingBox())?.height).toBe(before);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
});
