import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { makeMusicXml, makePdf, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';

const ROOT = resolve(import.meta.dirname, '..');
const STATIC_DIST = join(ROOT, 'apps', 'web', 'dist-static');
const BASE_PATH = '/per-chordas-ad-astra/';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.bcmap': 'application/octet-stream',
};

function startStaticServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (!reqUrl.pathname.startsWith(BASE_PATH)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const rel = reqUrl.pathname.slice(BASE_PATH.length) || 'index.html';
      const target = resolve(STATIC_DIST, rel);
      if (!target.startsWith(STATIC_DIST) || !existsSync(target)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(target)] ?? 'application/octet-stream' });
      res.end(readFileSync(target));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Unexpected server address'));
        return;
      }
      resolvePromise({
        server,
        url: `http://127.0.0.1:${String(address.port)}${BASE_PATH}`,
      });
    });
  });
}

test('static build runs with zero backend under a GitHub Pages subpath and persists in IndexedDB', async ({
  page,
}) => {
  if (!existsSync(join(STATIC_DIST, 'index.html'))) {
    execFileSync('pnpm', ['--filter', '@pcaa/web', 'build'], {
      cwd: ROOT,
      env: {
        ...process.env,
        VITE_STORAGE_MODE: 'static',
        VITE_BASE_PATH: BASE_PATH,
        VITE_OUT_DIR: 'dist-static',
      },
      stdio: 'inherit',
    });
  }

  const { server, url } = await startStaticServer();
  const failedRequests: string[] = [];
  page.on('response', (res) => {
    if (res.status() >= 400) failedRequests.push(`${String(res.status())} ${res.url()}`);
  });

  try {
    await page.goto(url);
    await expect(page.getByTestId('sync-pill')).toContainText('Saved in browser');
    await expect(page.getByTestId('topbar-sponsor')).toBeVisible();
    await expect(page.getByTestId('topbar-privacy')).toHaveAttribute(
      'href',
      `${BASE_PATH}privacy.html`,
    );
    const privacy = await page.request.get(`${url}privacy.html`);
    expect(privacy.status()).toBe(200);
    const privacyText = await privacy.text();
    expect(privacyText).toContain('Last updated 4 December 2026');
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

    expect(failedRequests).toEqual([]);
  } finally {
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
  }
});
