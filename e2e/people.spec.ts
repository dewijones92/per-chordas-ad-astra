import { makeMscx, PIANO_WALTZ, zipScore } from '../packages/fixtures/src/index.ts';
import { expect, test } from '@playwright/test';
import { createPiece, eventuallyInRemote } from './support/helpers.ts';
import { strings, units } from '../apps/web/src/strings.ts';

test('a second person signed in through the gate gets their own practice log, and the first keeps theirs', async ({
  page,
  browser,
}) => {
  const id = await createPiece(page, 'Shared Waltz', { pdf: false });
  await page.getByTestId('practice-start').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('practice-finish').click();
  await page.getByTestId('practice-save').click();
  await expect(page.getByText('1 sessions')).toBeVisible();
  const month = new Date().toISOString().slice(0, 7).replace('-', '/');
  const log = await eventuallyInRemote(`log/${month}.jsonl`, (t) => t.includes('"shared-waltz"'));
  const waltzLines = log.split('\n').filter((line) => line.includes('"shared-waltz"'));
  expect(waltzLines).toHaveLength(1);
  expect(waltzLines[0]).not.toContain('"who"');

  const hers = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const wife = await hers.newPage();
  await wife.goto(`/piece/${id}`);
  await expect(wife.getByText('0 sessions')).toBeVisible();
  await wife.goto('/log');
  await expect(wife.getByTestId('streak')).toHaveText('0');
  await expect(wife.locator('main')).not.toContainText('Shared Waltz');
  await wife.goto(`/piece/${id}`);
  await wife.getByTestId('practice-start').click();
  await wife.waitForTimeout(1200);
  await wife.getByTestId('practice-finish').click();
  await wife.getByTestId('practice-save').click();
  await expect(wife.getByText('1 sessions')).toBeVisible();
  await eventuallyInRemote(`log/${month}.jsonl`, (t) => t.includes('"who":"partner.name"'));

  await page.goto('/log');
  await expect(page.getByTestId('session-list')).toContainText('Shared Waltz');
  await page.goto(`/piece/${id}`);
  await expect(page.getByText('1 sessions')).toBeVisible();
  await hers.close();
});

test('a second person has their own hand bests on a hard bit and sees none of the first person’s', async ({
  page,
  browser,
}) => {
  const id = await createPiece(page, 'Hands Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Hands Waltz.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const bits = `/api/pieces/${id}/hard-bits/hands-waltz.mscz`;
  await page.request.put(bits, {
    data: [{ id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0.6 }],
  });
  const raised = await page.request.put(`${bits}/b1/best`, {
    data: { bestSpeed: 0.9, hand: 'right' },
  });
  expect(raised.status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId('hard-bit-best')).toHaveText(
    strings.playAlong.bestHands(units.bestRight(90), units.bestBoth(60)),
  );

  const hers = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const wife = await hers.newPage();
  await wife.goto(`/piece/${id}`);
  await expect(wife.getByTestId('hard-bit')).toContainText('Opening');
  await expect(wife.getByTestId('hard-bit-best')).toHaveText(strings.playAlong.best(0));
  const hersRaised = await wife.request.put(`${bits}/b1/best`, {
    data: { bestSpeed: 0.4, hand: 'left' },
  });
  expect(hersRaised.status()).toBe(200);
  await wife.reload();
  await expect(wife.getByTestId('hard-bit-best')).toHaveText(
    strings.playAlong.bestHands(units.bestLeft(40)),
  );

  await page.reload();
  await expect(page.getByTestId('hard-bit-best')).toHaveText(
    strings.playAlong.bestHands(units.bestRight(90), units.bestBoth(60)),
  );
  await hers.close();
});
