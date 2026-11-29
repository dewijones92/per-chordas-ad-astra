import { expect, test } from '@playwright/test';
import { strings } from '../apps/web/src/strings.ts';

test('health reports the build and a clean sync state', async ({ request }) => {
  const res = await request.get('/healthz');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ ok: true, version: 'e2e', sync: { lastError: null } });
});

test('unknown pages show the lost-in-space page rather than a blank screen', async ({ page }) => {
  await page.goto('/nowhere/at/all');
  await expect(page.getByRole('heading', { name: /Lost in space/ })).toBeVisible();
});

test('an expired sign-in HTML page or 401 on /api/sync shows Sign-in expired and reloads on click', async ({
  page,
}) => {
  await page.goto('/');
  const pill = page.getByTestId('sync-pill');
  await expect(pill).toHaveAttribute('data-tone', 'github', { timeout: 15_000 });

  let expired = true;
  await page.route('**/api/sync', async (route) => {
    if (expired) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><a href="/oauth2/start">Sign in with Google</a>',
      });
    } else {
      await route.continue();
    }
  });

  await page.goto('/tools');
  await expect(pill).toHaveAttribute('data-tone', 'auth', { timeout: 15_000 });
  await expect(pill).toContainText(strings.sync.authExpired);
  await expect(pill).toBeEnabled();

  expired = false;
  await Promise.all([page.waitForEvent('load'), pill.click()]);
  await expect(pill).toHaveAttribute('data-tone', 'github', { timeout: 15_000 });
});
