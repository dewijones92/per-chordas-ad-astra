import { expect, test, type Page } from '@playwright/test';
import { createPiece, openLibrary } from './support/helpers.ts';
import { closeServer, ensureStaticBuild, startStaticServer } from './support/static-site.ts';
import { strings } from '../apps/web/src/strings.ts';

const WHOLE_WINDOW = { x: 0, y: 0, width: 1440, height: 900 };

const notesBox = (page: Page) => page.getByTestId('piece-notes');
const warning = (page: Page) => page.getByTestId('changed-elsewhere');
const theirs = (page: Page) => page.getByTestId('changed-elsewhere-theirs');
const pill = (page: Page) => page.getByTestId('sync-pill');
const held = (page: Page) => page.getByTestId('setlists-held');

const storedNotes = async (page: Page, id: string) =>
  ((await (await page.request.get(`/api/pieces/${id}`)).json()) as { notes: string }).notes;

const storedSetlists = async (page: Page) =>
  (
    (await (await page.request.get('/api/setlists')).json()) as { setlists: { name: string }[] }
  ).setlists.map((s) => s.name);

async function openNotes(page: Page): Promise<void> {
  if (!(await notesBox(page).isVisible()))
    await page.getByText(strings.piece.sections.notes, { exact: true }).click();
  await expect(notesBox(page)).toBeVisible();
}

const patchAnswer = (page: Page, id: string) =>
  page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/pieces/${id}`,
  );

const scoreBox = (page: Page) => page.locator('.score-frame').boundingBox();

test.afterEach(async ({ page }) => {
  await page.request.put('/api/setlists', { data: { setlists: [] } });
});

test('notes typed in a tab that is out of date are refused, and neither version is lost', async ({
  page,
}) => {
  const id = await createPiece(page, 'Two Tabs');
  const other = await page.context().newPage();
  other.on('dialog', (dialog) => void dialog.accept());
  await other.goto(`/piece/${id}`);
  await expect(other.locator('.page canvas').first()).toBeVisible();
  await openNotes(page);
  await openNotes(other);
  const before = await scoreBox(other);

  await notesBox(page).fill('Left hand first');
  await expect.poll(() => storedNotes(page, id)).toBe('Left hand first');

  const answer = patchAnswer(other, id);
  await notesBox(other).fill('Slower at bar 9');
  expect((await answer).status()).toBe(409);
  expect(await storedNotes(page, id)).toBe('Left hand first');
  await expect(notesBox(other)).toHaveValue('Slower at bar 9');

  await expect(warning(other)).toContainText(strings.changedElsewhere.what.notes);
  await expect(theirs(other)).toHaveText('Left hand first');
  await expect(pill(other)).toContainText(strings.sync.changedElsewhere);
  await expect(pill(other)).toHaveAttribute('data-tone', 'error');
  expect(await scoreBox(other)).toEqual(before);
  await other.screenshot({ path: 'evidence/changed-elsewhere-notes.png' });

  await other.reload();
  await expect(warning(other)).toBeVisible();
  await expect(notesBox(other)).toHaveValue('Slower at bar 9');

  await other.getByTestId('changed-elsewhere-both').click();
  await expect.poll(() => storedNotes(page, id)).toBe('Left hand first\n\nSlower at bar 9');
  await expect(warning(other)).toHaveCount(0);
  await expect(pill(other)).not.toHaveAttribute('data-tone', 'error');

  await notesBox(page).fill('Left hand first, then both');
  await expect(theirs(page)).toContainText('Slower at bar 9');
  await page.getByTestId('changed-elsewhere-take').click();
  await expect(notesBox(page)).toHaveValue('Left hand first\n\nSlower at bar 9');
  await expect(warning(page)).toHaveCount(0);
  await other.close();
});

test('the warning stays in sight in distraction-free mode, leaves the score where it is, and leads to the choices', async ({
  page,
}) => {
  const id = await createPiece(page, 'Quiet Warning');
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await openNotes(page);
  const elsewhere = await page.request.patch(`/api/pieces/${id}`, {
    data: { notes: 'From the phone' },
  });
  expect(elsewhere.ok()).toBe(true);

  await page.route(`**/api/pieces/${id}`, async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 4_000));
    await route.continue();
  });
  await notesBox(page).fill('From the laptop');
  await page.getByTestId('distraction-free-toggle').click();
  await expect(page.locator('.topbar')).toBeHidden();
  await page.mouse.move(200, 500);
  await page.mouse.move(230, 500, { steps: 3 });
  await expect.poll(() => scoreBox(page)).toEqual(WHOLE_WINDOW);

  const quiet = page.getByTestId('distraction-free-sync');
  await expect(quiet).toContainText(strings.sync.changedElsewhere);
  await expect(page.locator('.dock')).toBeHidden();
  await expect(quiet).toBeVisible();
  expect(await scoreBox(page)).toEqual(WHOLE_WINDOW);
  await page.screenshot({ path: 'evidence/changed-elsewhere-distraction-free.png' });

  await quiet.click();
  await expect(warning(page)).toBeInViewport();
  await page.getByTestId('changed-elsewhere-mine').click();
  await expect.poll(() => storedNotes(page, id)).toBe('From the laptop');
  await expect(quiet).toHaveCount(0);
});

test('two library tabs keep each other’s setlists, and a change to the same setlist is held back and said', async ({
  page,
}) => {
  await page.request.put('/api/setlists', {
    data: { setlists: [{ id: 'warm-ups', name: 'Warm-ups', pieceIds: [] }] },
  });
  const rename = async (tab: Page, from: RegExp, to: string) => {
    await tab.getByRole('button', { name: from }).click();
    tab.once('dialog', (dialog) => void dialog.accept(to));
    await tab.getByRole('button', { name: strings.library.rename, exact: true }).click();
  };
  await openLibrary(page);
  await expect(page.getByRole('button', { name: /^Warm-ups/ })).toBeVisible();
  const other = await page.context().newPage();
  await openLibrary(other);
  await expect(other.getByRole('button', { name: /^Warm-ups/ })).toBeVisible();

  page.once('dialog', (dialog) => void dialog.accept('Gig'));
  await page.getByTestId('new-setlist').click();
  await expect.poll(() => storedSetlists(page)).toEqual(['Warm-ups', 'Gig']);

  await rename(other, /^Warm-ups/, 'Daily');
  await expect.poll(() => storedSetlists(page)).toEqual(['Daily', 'Gig']);
  await expect(other.getByRole('button', { name: /^Gig/ })).toBeVisible();
  await expect(held(other)).toHaveCount(0);

  await rename(page, /^Warm-ups/, 'Morning');
  await expect(held(page)).toContainText(strings.setlistEdits.rename('Warm-ups', 'Morning'));
  await expect(page.getByRole('button', { name: /^Daily/ })).toBeVisible();
  await expect(pill(page)).toContainText(strings.sync.changedElsewhere);
  expect(await storedSetlists(page)).toEqual(['Daily', 'Gig']);
  await page.screenshot({ path: 'evidence/changed-elsewhere-setlist.png' });

  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(held(page)).toContainText(strings.setlistEdits.rename('Warm-ups', 'Morning'));

  await page.route('**/api/setlists', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  );
  const failed = page.waitForEvent('requestfailed', (r) => r.method() === 'PUT');
  await page.getByTestId('setlists-held-again').click();
  await failed;
  await expect(page.getByTestId('setlists-held-again')).toBeEnabled();
  await expect(held(page)).toContainText(strings.setlistEdits.rename('Warm-ups', 'Morning'));
  await expect(page.getByRole('button', { name: /^Daily/ })).toBeVisible();
  await page.unroute('**/api/setlists');

  await page.getByTestId('setlists-held-again').click();
  await expect.poll(() => storedSetlists(page)).toEqual(['Morning', 'Gig']);
  await expect(held(page)).toHaveCount(0);
  await other.close();
});

test('two tabs of the browser-only app warn in the same way, with no server', async ({ page }) => {
  const { server, url } = await startStaticServer(ensureStaticBuild());
  try {
    await page.goto(url);
    await page.getByTestId('new-piece').click();
    const dialog = page.getByTestId('new-piece-dialog');
    await dialog.locator('input[name="title"]').fill('Static Two Tabs');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(page).toHaveURL(/#\/piece\/static-two-tabs/);
    const other = await page.context().newPage();
    await other.goto(`${url}#/piece/static-two-tabs`);
    await expect(other.getByRole('heading', { name: 'Static Two Tabs' })).toBeVisible();
    await openNotes(page);
    await openNotes(other);

    const saved = page.waitForEvent('console', (m) =>
      m.text().startsWith('dewidebug repo piece patched'),
    );
    await notesBox(page).fill('From the first tab');
    await saved;
    await notesBox(other).fill('From the second tab');

    await expect(theirs(other)).toHaveText('From the first tab');
    await expect(notesBox(other)).toHaveValue('From the second tab');
    await expect(pill(other)).toContainText(strings.sync.changedElsewhere);
    await other.getByTestId('changed-elsewhere-both').click();
    await expect(warning(other)).toHaveCount(0);
    await expect(async () => {
      await page.reload();
      await openNotes(page);
      await expect(notesBox(page)).toHaveValue('From the first tab\n\nFrom the second tab', {
        timeout: 1_000,
      });
    }).toPass({ timeout: 15_000 });
    await other.close();
  } finally {
    await closeServer(server);
  }
});
