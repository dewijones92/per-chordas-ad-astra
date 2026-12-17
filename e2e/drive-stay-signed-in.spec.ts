import { expect, test, type BrowserContext, type Route } from '@playwright/test';
import { strings } from '../apps/web/src/strings.ts';
import { createFakeDriveFetch } from '../apps/web/test/fake-drive.ts';
import { closeServer, ensureStaticBuild, startStaticServer } from './support/static-site.ts';

const HELPER = 'https://drive-auth.test';

interface HelperLog {
  refreshed: string[];
  revoked: string[];
  passesSeenByDrive: Set<string>;
}

async function standInForGoogle(context: BrowserContext, appUrl: string): Promise<HelperLog> {
  const log: HelperLog = { refreshed: [], revoked: [], passesSeenByDrive: new Set() };
  const drive = createFakeDriveFetch();
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  };

  await context.route(`${HELPER}/**`, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (url.pathname === '/start') {
      const state = url.searchParams.get('state') ?? '';
      await route.fulfill({
        status: 302,
        headers: {
          location: `${appUrl}#/drive-signed-in?state=${state}&token=pass-1&expires=3599&sealed=sealed-1`,
        },
      });
      return;
    }
    const body = JSON.parse(request.postData() ?? '{}') as { sealed?: string };
    if (url.pathname === '/refresh') {
      log.refreshed.push(body.sealed ?? '');
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({ accessToken: 'pass-2', expiresIn: 3599 }),
      });
      return;
    }
    if (url.pathname === '/revoke') {
      log.revoked.push(body.sealed ?? '');
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({ status: 404, headers: cors });
  });

  await context.route('https://www.googleapis.com/**', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    const auth = (await request.allHeaders())['authorization'] ?? '';
    log.passesSeenByDrive.add(auth.replace(/^Bearer /, ''));
    const raw = request.postDataBuffer();
    const isUpload = request.url().includes('/upload/');
    const res = await drive.fetchImpl(request.url(), {
      method: request.method(),
      headers: await request.allHeaders(),
      ...(raw === null
        ? {}
        : { body: isUpload ? new Blob([new Uint8Array(raw)]) : raw.toString('utf8') }),
    });
    await route.fulfill({
      status: res.status,
      headers: { ...cors, 'content-type': res.headers.get('content-type') ?? 'application/json' },
      body: Buffer.from(await res.arrayBuffer()),
    });
  });

  return log;
}

test('signed in to Google Drive stays signed in across tabs until Switch to browser storage', async ({
  browser,
}) => {
  const dist = ensureStaticBuild('dist-static-auth', {
    VITE_GOOGLE_CLIENT_ID: 'e2e-client-id',
    VITE_DRIVE_AUTH_URL: HELPER,
  });
  const { server, url } = await startStaticServer(dist);
  const context = await browser.newContext();
  try {
    const log = await standInForGoogle(context, url);
    const first = await context.newPage();
    await first.goto(`${url}#/tools`);
    const pill = first.getByTestId('sync-pill');
    await expect(pill).toHaveText(strings.storage.connectDrive);

    await pill.click();
    await expect(pill).toHaveText(strings.storage.driveConnected, { timeout: 15_000 });
    expect(new URL(first.url()).hash).toBe('#/tools');
    expect(log.passesSeenByDrive.has('pass-1')).toBe(true);
    expect(log.refreshed).toEqual([]);

    const later = await context.newPage();
    await later.goto(url);
    await expect(later.getByTestId('sync-pill')).toHaveText(strings.storage.driveConnected, {
      timeout: 15_000,
    });
    await expect.poll(() => log.refreshed).toEqual(['sealed-1']);
    await expect.poll(() => log.passesSeenByDrive.has('pass-2')).toBe(true);

    await later.getByTestId('sync-pill').click();
    await later.getByTestId('drive-disconnect').click();
    await expect(later.getByTestId('sync-pill')).toHaveText(strings.storage.connectDrive);
    await expect.poll(() => log.revoked).toEqual(['sealed-1']);
    expect(await later.evaluate(() => localStorage.getItem('pcaa.drive.sealed.v1'))).toBeNull();
  } finally {
    await context.close();
    await closeServer(server);
  }
});
