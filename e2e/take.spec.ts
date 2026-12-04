import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createPiece, watchVoices } from './support/helpers.ts';
import { fakeMidi, installFakeMidi } from './support/fake-midi.ts';
import { tips } from '../apps/web/src/strings.ts';

const KB = 'kb1';

const waltzXml = () => ({
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
});

const canvas = (page: Page) => page.getByTestId('playalong-canvas');
const status = (page: Page) => page.getByTestId('playalong-take-status');
const number = async (locator: Locator, attribute: string) =>
  Number(await locator.getAttribute(attribute));

async function open(page: Page, title: string): Promise<void> {
  await installFakeMidi(page, { mode: 'allowed', devices: [{ id: KB, name: 'Fake Piano' }] });
  await createPiece(page, title, { pdf: false });
  await fakeMidi(page).forgetRequests();
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  await expect(canvas(page)).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-compact').click();
  await expect(canvas(page)).toBeInViewport();
}

async function pressWhenPast(page: Page, pitch: number, position: number): Promise<void> {
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 20_000 })
    .toBeGreaterThan(position);
  await fakeMidi(page).noteOn(KB, pitch);
}

test('a take of three played notes shows as ghosts and can be heard again', async ({ page }) => {
  const voices = await watchVoices(page);
  await open(page, 'Record A Take');
  await page.getByTestId('playalong-compact').click();
  await expect(page.getByTestId('notation-svg')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('playalong-speed').fill('50');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveCount(0);
  await expect(page.getByTestId('playalong-take')).toBeDisabled();

  const barHeight = async () =>
    (await page.getByTestId('playalong-record').locator('..').boundingBox())?.height ?? -1;
  const heightBefore = await barHeight();
  await page.getByTestId('playalong-record').click();
  await expect(page.getByTestId('playalong-record')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');

  await pressWhenPast(page, 59, 0.15);
  await pressWhenPast(page, 62, 0.4);
  await pressWhenPast(page, 67, 0.7);
  await expect(status(page)).toHaveAttribute('data-state', 'recording');
  await expect(status(page)).toHaveAttribute('data-notes', '3');
  expect(await barHeight()).toBe(heightBefore);
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 20_000 })
    .toBeGreaterThan(1);
  for (const pitch of [59, 62, 67]) await fakeMidi(page).noteOff(KB, pitch);

  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await expect(status(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
  await expect(status(page)).toHaveAttribute('data-notes', '3');
  expect(await barHeight()).toBe(heightBefore);
  await expect(page.getByTestId('playalong-record')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('playalong-take')).toBeEnabled();

  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect(canvas(page)).toHaveAttribute('data-position', '0.000');
  await expect(canvas(page)).toHaveAttribute('data-ghosts', '3', { timeout: 10_000 });

  await page.getByRole('button', { name: 'Mute Piano RH' }).click();
  await page.getByRole('button', { name: 'Mute Piano LH' }).click();
  const before = (await voices()).length;
  await page.getByTestId('playalong-take').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 30_000 })
    .toBeGreaterThan(1.6);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  expect((await voices()).length - before).toBe(3);
});

test('Q arms Record, and Wait for me does not record', async ({ page }) => {
  await open(page, 'Record Keys');
  const record = page.getByTestId('playalong-record');
  await expect(record).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('q');
  await expect(record).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('q');
  await expect(record).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('playalong-wait').click();
  await expect(page.getByTestId('playalong-wait')).toHaveAttribute('aria-pressed', 'true');
  await expect(record).toBeDisabled();
  await expect(record).toHaveAttribute('title', tips.playAlong.recordNotInWait);
  await expect(status(page)).toHaveCount(0);
});
