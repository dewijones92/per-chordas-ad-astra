import { makeMscx, PIANO_WALTZ, zipScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import {
  CLICK_PITCHES,
  createPiece,
  onlyTheseInToday,
  openLibrary,
  recordBriefly,
  switchSaved,
  watchVoices,
} from './support/helpers.ts';
import { strings, units } from '../apps/web/src/strings.ts';

async function waltzWithBit(page: Page, title: string, bestSpeed: number): Promise<string> {
  const id = await createPiece(page, title, { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: `${title}.mscz`,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const saved = await page.request.put(`/api/pieces/${id}/hard-bits/${id}.mscz`, {
    data: [{ id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed }],
  });
  expect(saved.status()).toBe(200);
  return id;
}

const opening = (piece: string) => units.session.nameIn('Opening', piece);
const toPiece = (id: string) => new RegExp(`/piece/${id}$`);

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a timed session walks Practise today, chimes when time is up, waits, and moves on only when asked', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const voices = await watchVoices(page);
  const chimes = async () =>
    (await voices())
      .filter((v) => v.kind === 'osc' && v.type === 'triangle' && CLICK_PITCHES.includes(v.hz))
      .map((v) => v.hz);
  await page.clock.install();
  const alpha = await waltzWithBit(page, 'Session Alpha', 0.2);
  const beta = await waltzWithBit(page, 'Session Beta', 0.3);

  await onlyTheseInToday(page, [alpha, beta]);
  await openLibrary(page);
  await expect(page.getByTestId('today-item')).toHaveCount(2);
  const minutes = page.getByTestId('session-minutes');
  await expect(minutes).toHaveValue('5');
  await minutes.fill('1');

  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(toPiece(alpha));
  const card = page.getByTestId('session-card');
  await expect(page.locator('.dock').getByTestId('session-card')).toBeVisible();
  await expect(card).toHaveAttribute('data-phase', 'running');
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(1, 2, opening('Session Alpha')),
  );
  await expect(page.getByTestId('session-clock')).toContainText('left');
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  expect(await chimes()).toEqual([]);

  await page.clock.fastForward('01:05');
  await expect(card).toHaveAttribute('data-phase', 'timeUp');
  await expect(page.getByTestId('session-status')).toHaveText(strings.session.timeUp);
  await expect.poll(chimes).toEqual([784, 1175, 1760]);
  await expect(page).toHaveURL(toPiece(alpha));

  await page.clock.fastForward('10:00');
  await expect(card).toHaveAttribute('data-phase', 'timeUp');
  await expect(page).toHaveURL(toPiece(alpha));
  expect(await chimes()).toHaveLength(3);

  await page.getByTestId('session-more').click();
  await expect(card).toHaveAttribute('data-phase', 'running');
  await page.clock.fastForward('02:05');
  await expect(card).toHaveAttribute('data-phase', 'timeUp');
  await expect.poll(chimes).toHaveLength(6);

  await page.getByTestId('session-next').click();
  await expect(page).toHaveURL(toPiece(beta));
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(2, 2, opening('Session Beta')),
  );
  await expect(card).toHaveAttribute('data-phase', 'running');
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(page.getByTestId('session-next')).toHaveText(strings.session.finishList);

  await page.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect(page.locator('.timed-float[data-testid="session-card"]')).toBeVisible();
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(2, 2, opening('Session Beta')),
  );
  await page
    .getByTestId('piece-card')
    .filter({ hasText: 'Session Alpha' })
    .getByRole('link')
    .click();
  await expect(page).toHaveURL(toPiece(alpha));
  await expect(page.locator('.dock').getByTestId('session-card')).toBeVisible();
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(2, 2, opening('Session Beta')),
  );
  await expect(card).toHaveAttribute('data-phase', 'running');

  await page.getByTestId('session-end').click();
  await expect(page.getByTestId('session-summary')).toContainText('1 of 2 items');
  await page.getByTestId('session-close').click();
  await expect(card).toHaveCount(0);

  await openLibrary(page);
  await expect(page.getByTestId('session-minutes')).toHaveValue('1');
});

test('time up in the middle of a looping pass lets the pass finish, then pauses play-along, and a reload ends the session', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install();
  const gamma = await waltzWithBit(page, 'Session Gamma', 0.2);

  await onlyTheseInToday(page, [gamma]);
  await openLibrary(page);
  await expect(page.getByTestId('today-item')).toHaveCount(1);
  await page.getByTestId('session-minutes').fill('1');
  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(toPiece(gamma));
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  const card = page.getByTestId('session-card');
  await expect(card).toHaveAttribute('data-phase', 'running');

  await page.clock.fastForward('01:05');
  await expect(card).toHaveAttribute('data-phase', /finishing|timeUp/);
  await expect(card).toHaveAttribute('data-phase', 'timeUp', { timeout: 30_000 });
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('session-status')).toHaveText(strings.session.timeUp);
  await expect(page.getByTestId('session-next')).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('two rounds halve each item’s minutes, walk the list twice and say round 2', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install();
  const alpha = await waltzWithBit(page, 'Rounds Alpha', 0.2);
  const beta = await waltzWithBit(page, 'Rounds Beta', 0.3);

  await onlyTheseInToday(page, [alpha, beta]);
  await openLibrary(page);
  await expect(page.getByTestId('today-item')).toHaveCount(2);
  const twice = page.getByTestId('session-rounds');
  await expect(twice).toBeVisible();
  await expect(twice).not.toBeChecked();
  await page.getByTestId('session-minutes').fill('2');
  await twice.check();
  await switchSaved(page, 'sessionRounds', true);

  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(toPiece(alpha));
  const card = page.getByTestId('session-card');
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(1, 4, opening('Rounds Alpha')),
  );
  await expect(page.getByTestId('session-round')).toHaveText(strings.session.round(1, 2));
  await expect(card).toHaveAttribute('data-phase', 'running');

  await page.clock.fastForward('01:05');
  await expect(card).toHaveAttribute('data-phase', 'timeUp');

  await page.getByTestId('session-next').click();
  await expect(page).toHaveURL(toPiece(beta));
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(2, 4, opening('Rounds Beta')),
  );
  await expect(page.getByTestId('session-round')).toHaveText(strings.session.round(1, 2));

  await page.getByTestId('session-next').click();
  await expect(page).toHaveURL(toPiece(alpha));
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(3, 4, opening('Rounds Alpha')),
  );
  await expect(page.getByTestId('session-round')).toHaveText(strings.session.round(2, 2));
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(card).toHaveAttribute('data-phase', 'running');

  await page.getByTestId('session-next').click();
  await expect(page).toHaveURL(toPiece(beta));
  await expect(page.getByTestId('session-round')).toHaveText(strings.session.round(2, 2));
  await expect(page.getByTestId('session-next')).toHaveText(strings.session.finishList);
  await page.getByTestId('session-next').click();
  await expect(page.getByTestId('session-summary')).toContainText('4 of 4 items');
  await page.getByTestId('session-close').click();

  await openLibrary(page);
  await expect(page.getByTestId('session-rounds')).toBeChecked();
  await page.getByTestId('session-rounds').uncheck();
  await switchSaved(page, 'sessionRounds', false);
});

test('Next asks before it drops a recording that was not kept: no keeps the take, yes moves on', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const alpha = await waltzWithBit(page, 'Take Alpha', 0.2);
  const beta = await waltzWithBit(page, 'Take Beta', 0.3);

  await onlyTheseInToday(page, [alpha, beta]);
  await openLibrary(page);
  await expect(page.getByTestId('today-item')).toHaveCount(2);
  await page.getByTestId('session-start').click();
  await expect(page).toHaveURL(toPiece(alpha));
  await expect(page.getByTestId('session-card')).toHaveAttribute('data-phase', 'running');
  await recordBriefly(page);
  await expect(page.getByTestId('recording-ready')).toBeVisible();

  const questions: string[] = [];
  page.once('dialog', (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByTestId('session-next').click();
  await expect.poll(() => questions).toEqual([strings.session.unkeptTakeConfirm]);
  await expect(page).toHaveURL(toPiece(alpha));
  await expect(page.getByTestId('recording-ready')).toBeVisible();
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(1, 2, opening('Take Alpha')),
  );

  page.once('dialog', (dialog) => {
    questions.push(dialog.message());
    void dialog.accept();
  });
  await page.getByTestId('session-next').click();
  await expect(page).toHaveURL(toPiece(beta));
  expect(questions).toHaveLength(2);
  await expect(page.getByTestId('session-item')).toHaveText(
    strings.session.item(2, 2, opening('Take Beta')),
  );
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
});
