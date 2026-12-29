import { expect, test } from '@playwright/test';
import { makeMusicXml, makePdf, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { strings as mandarin } from '../apps/web/src/strings/zh-hant-tw.ts';
import { strings } from '../apps/web/src/strings.ts';
import { createPiece } from './support/helpers.ts';
import {
  BASE_PATH,
  closeServer,
  ensureStaticBuild,
  startStaticServer,
} from './support/static-site.ts';

test('a library downloaded from the Pi app imports into the public app, scores and all', async ({
  page,
}) => {
  const dist = ensureStaticBuild();
  const id = await createPiece(page, 'Carried Nocturne');
  await page.goto('/tools');
  const downloading = page.waitForEvent('download');
  await page.getByTestId('library-download').click();
  const download = await downloading;
  const result = page.getByTestId('library-zip-result');
  await expect(result).toHaveAttribute('data-outcome', 'done');
  expect(download.suggestedFilename()).toMatch(/^per-chordas-ad-astra-.+-\d{4}-\d{2}-\d{2}\.zip$/);
  await expect(result).toHaveText(strings.libraryZip.downloaded(download.suggestedFilename()));
  const zip = await download.path();

  const { server, url } = await startStaticServer(dist);
  try {
    await page.goto(`${url}#/tools`);
    await page.getByTestId('library-import-file').setInputFiles({
      name: 'notes.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('not a zip'),
    });
    await expect(result).toHaveAttribute('data-outcome', 'failed');
    await expect(result).toContainText(strings.libraryZip.importFailed('').trim());

    await page.getByTestId('library-import-file').setInputFiles(zip);
    await expect(result).toHaveAttribute('data-outcome', 'done', { timeout: 20_000 });
    await expect(result).toContainText(/^✅ \d+ pieces? imported$/);
    await page.goto(`${url}#/piece/${id}`);
    await expect(page.getByRole('heading', { name: 'Carried Nocturne' })).toBeVisible();
    await expect(page.locator('.score-frame canvas').first()).toBeVisible({ timeout: 15_000 });

    await page.goto(`${url}#/tools`);
    await page.getByTestId('library-import-file').setInputFiles(zip);
    await expect(result).toHaveAttribute('data-outcome', 'done', { timeout: 20_000 });
    await expect(result).toContainText(
      /^✅ 0 pieces imported \(\d+ already here, left as they are\)$/,
    );
  } finally {
    await closeServer(server);
  }
});

test('static build runs with zero backend under a GitHub Pages subpath and persists in IndexedDB', async ({
  page,
}) => {
  const { server, url } = await startStaticServer(ensureStaticBuild());
  const failedRequests: string[] = [];
  page.on('response', (res) => {
    if (res.status() >= 400) failedRequests.push(`${String(res.status())} ${res.url()}`);
  });
  const askedServer: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (req.method() !== 'GET' || pathname.includes('/api/')) askedServer.push(req.url());
  });

  try {
    await page.goto(url);
    await expect(page.getByTestId('sync-pill')).toContainText('Saved in browser');
    await page.getByTestId('language-zh').click();
    await expect(page.getByTestId('sync-pill')).toHaveText(mandarin.storage.localOnly);
    await page.reload();
    await expect(page.getByTestId('sync-pill')).toHaveText(mandarin.storage.localOnly);
    await page.getByTestId('language-en').click();
    await expect(page.getByTestId('sync-pill')).toHaveText(strings.storage.localOnly);
    await expect(page.getByTestId('topbar-sponsor')).toBeVisible();
    await expect(page.getByTestId('topbar-privacy')).toHaveAttribute(
      'href',
      `${BASE_PATH}privacy.html`,
    );
    await page.goto(`${url}#/tools`);
    await expect(page.getByRole('heading', { name: strings.tools.title })).toBeVisible();
    await expect(page.getByTestId('problem-start')).toHaveCount(0);
    await page.locator('.brand').click();
    const privacy = await page.request.get(`${url}privacy.html`);
    expect(privacy.status()).toBe(200);
    const privacyText = await privacy.text();
    expect(privacyText).toContain('Last updated 17 December 2026');
    expect(privacyText).toContain('Limited Use');
    expect(privacyText).toContain('recorded, saved, or sent anywhere');

    await page.getByTestId('new-piece').click();
    const dialog = page.getByTestId('new-piece-dialog');
    await dialog.locator('input[name="title"]').fill('Static Moonlight');
    await dialog.locator('input[name="score"]').setInputFiles({
      name: 'moonlight.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(makePdf(['Page one'])),
    });
    await dialog.locator('input[name="music"]').setInputFiles({
      name: 'waltz.musicxml',
      mimeType: 'application/xml',
      buffer: Buffer.from(makeMusicXml(PIANO_WALTZ), 'utf8'),
    });
    await dialog.getByRole('button', { name: 'Create' }).click();

    await expect(page).toHaveURL(/#\/piece\/static-moonlight/);
    await expect(page.getByRole('heading', { name: 'Static Moonlight' })).toBeVisible();
    await expect(page.getByTestId('playalong-play')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.score-frame canvas').first()).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Static Moonlight' })).toBeVisible();
    await expect(page.getByTestId('playalong-play')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.score-frame canvas').first()).toBeVisible({ timeout: 15_000 });

    await expect(page.getByTestId('dock-playalong')).toBeAttached();
    await expect(page.getByTestId('problem-start')).toHaveCount(0);
    expect(askedServer).toEqual([]);
    expect(failedRequests).toEqual([]);
  } finally {
    await closeServer(server);
  }
});
