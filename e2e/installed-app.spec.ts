import { expect, test, type Page } from '@playwright/test';
import { strings } from '../apps/web/src/strings.ts';
import {
  closeServer,
  ensureStaticBuild,
  startStaticServer,
  type Gate,
} from './support/static-site.ts';

const SIGN_IN = '<!doctype html><title>Sign in</title><h1>Sign in with Google</h1>';
const PNG = [0x89, 0x50, 0x4e, 0x47];

interface Manifest {
  start_url: string;
  scope: string;
  display: string;
  icons: { src: string; sizes: string; purpose?: string }[];
}

const keptPages = (page: Page) =>
  page.evaluate(async () => {
    const kept: { cache: string; url: string; text: string }[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request, { ignoreVary: true });
        if (!response?.headers.get('content-type')?.includes('text/html')) continue;
        kept.push({ cache: name, url: request.url, text: await response.text() });
      }
    }
    return kept;
  });

test.use({ serviceWorkers: 'allow' });

test('the Pi gives the manifest and the worker their type, and never lets a browser keep them', async ({
  request,
}) => {
  for (const [path, type] of [
    ['/manifest.webmanifest', 'application/manifest+json'],
    ['/sw.js', 'javascript'],
  ] as const) {
    const response = await request.get(path);
    expect(response.headers()['content-type'], path).toContain(type);
    expect(response.headers()['cache-control'], path).toBe('no-cache');
  }
});

test('the app can be installed, opens again without a connection, and never keeps a sign-in page', async ({
  page,
}) => {
  const gate: Gate = { page: null };
  const { server, url } = await startStaticServer(ensureStaticBuild(), gate);
  const heading = page.getByRole('heading', { name: strings.library.title });
  try {
    await page.goto(url);
    await expect(heading).toBeVisible();
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    const address = new URL(href ?? '', url).href;
    const manifest = (await (await page.request.get(address)).json()) as Manifest;
    expect(manifest.display).toBe('standalone');
    expect(new URL(manifest.start_url, address).href).toBe(url);
    expect(new URL(manifest.scope, address).href).toBe(url);
    for (const icon of manifest.icons) {
      const bytes = await (await page.request.get(new URL(icon.src, address).href)).body();
      expect([...bytes.subarray(0, 4)], icon.src).toEqual(PNG);
      expect(`${String(bytes.readUInt32BE(16))}x${String(bytes.readUInt32BE(20))}`).toBe(
        icon.sizes,
      );
    }

    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ''))
      .toBe(`${url}sw.js`);
    const kept = await keptPages(page);
    expect(kept.map((each) => each.url)).toEqual([url]);
    expect(kept[0]?.text).toContain('<div id="root">');

    gate.page = SIGN_IN;
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Sign in with Google' })).toBeVisible();
    const sample = await page.evaluate(async (base) => {
      const response = await fetch(`${base}piano/not-kept.mp3`);
      return response.text();
    }, url);
    expect(sample).toBe(SIGN_IN);
    expect(await keptPages(page)).toEqual(kept);

    server.closeAllConnections();
    await closeServer(server);
    await page.goto(url);
    await expect(heading).toBeVisible();
    await page.locator('.nav a', { hasText: strings.nav.tools }).click();
    await expect(page.getByRole('heading', { name: strings.tools.title })).toBeVisible();
  } finally {
    if (server.listening) await closeServer(server);
  }
});
