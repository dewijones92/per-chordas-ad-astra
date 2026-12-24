import { makeMscx, PIANO_WALTZ, zipScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece, onlyTheseInToday, openLibrary } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const LAST_BAR = {
  id: 'b1',
  name: 'Last bar',
  from: 2,
  to: 2,
  fromBar: 3,
  toBar: 3,
  bestSpeed: 0.2,
};
const GONE = { ...LAST_BAR, name: 'Old coda', from: 8, to: 9, fromBar: 9, toBar: 10 };

async function waltzWith(
  page: Page,
  title: string,
  bit: typeof LAST_BAR,
  pdf: boolean,
): Promise<string> {
  const id = await createPiece(page, title, { pdf });
  await page.getByTestId('upload-music').setInputFiles({
    name: `${title}.mscz`,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const saved = await page.request.put(`/api/pieces/${id}/hard-bits/${id}.mscz`, { data: [bit] });
  expect(saved.status()).toBe(200);
  return id;
}

const storedBit = async (page: Page, id: string) =>
  (
    (await (await page.request.get(`/api/pieces/${id}/hard-bits`)).json()) as {
      files: Record<string, unknown[]>;
    }
  ).files[`${id}.mscz`]?.[0];

const lostText = strings.playAlong.hardBitLost(GONE.name, GONE.fromBar, GONE.toBar);

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('Practise today loops the bars a hard bit names, not the place it was saved at, and leaves the file alone', async ({
  page,
}) => {
  const id = await waltzWith(page, 'Moved Waltz', LAST_BAR, false);
  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  const logged = page.waitForEvent('console', (m) =>
    m.text().startsWith('dewidebug hard bit points at other bars now'),
  );

  await page.getByTestId('today-item').getByRole('link').click();

  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 3–3');
  await expect(
    page.getByTestId('hard-bit').getByRole('button', { name: LAST_BAR.name, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect((await logged).text()).toContain('using the bars it names');
  expect(await storedBit(page, id)).toMatchObject(LAST_BAR);
});

test('a hard bit whose bars are gone says so instead of looping others, from Practise today and in a timed session', async ({
  page,
}) => {
  const id = await waltzWith(page, 'Gone Waltz', GONE, true);
  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  await page.getByTestId('today-item').getByRole('link').click();

  const notice = page.getByTestId('hard-bit-lost-notice');
  await expect(notice).toContainText(lostText);
  await expect(page.getByTestId('playalong-loop')).toContainText(strings.playAlong.loopOff);
  await expect(page.getByTestId('hard-bit-lost')).toContainText(lostText);
  await expect(page.getByTestId('hard-bit')).toHaveCount(0);
  await expect(page.locator('.score-frame canvas').first()).toBeVisible();
  const during = await page.locator('.score-frame').boundingBox();
  await page.screenshot({ path: 'evidence/hard-bit-lost.png' });
  await notice.getByRole('button', { name: strings.playAlong.hardBitLostOk }).click();
  await expect(notice).toHaveCount(0);
  expect(await page.locator('.score-frame').boundingBox()).toEqual(during);
  expect(await storedBit(page, id)).toMatchObject(GONE);

  await openLibrary(page);
  await page.getByTestId('session-start').click();
  await expect(notice).toContainText(lostText);
  await expect(page.getByTestId('session-gone')).toHaveCount(0);
});
