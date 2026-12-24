import { makeMscx, PIANO_WALTZ, zipScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import {
  createPiece,
  eventuallyInRemote,
  onlyTheseInToday,
  openLibrary,
  remoteLog,
  toneFile,
  untilTodayIsRanked,
} from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('creating a piece with a PDF opens its score and commits both to GitHub', async ({ page }) => {
  const id = await createPiece(page, 'Lagrima', { tags: 'classical, learning' });
  expect(id).toBe('lagrima');
  await expect(page.getByTestId('piece-title')).toHaveText('Lagrima');
  await expect(page.locator('.page')).toHaveCount(3);
  await expect(page.locator('.page canvas').first()).toBeVisible();

  const json = await eventuallyInRemote('pieces/lagrima/piece.json');
  expect(JSON.parse(json)).toMatchObject({
    title: 'Lagrima',
    tags: ['classical', 'learning'],
    scores: [{ file: 'lagrima.pdf' }],
  });
  expect(await eventuallyInRemote('pieces/lagrima/scores/lagrima.pdf')).toMatch(/^%PDF-/);
  expect(remoteLog().join('\n')).toContain("Add piece 'Lagrima'");
});

test('search and tag filters narrow the library', async ({ page }) => {
  await createPiece(page, 'Malaguena', { tags: 'flamenco', pdf: false });
  await createPiece(page, 'Asturias', { tags: 'classical', pdf: false });
  await openLibrary(page);
  await page.getByLabel('Search pieces').fill('malag');
  await expect(page.getByTestId('piece-card')).toHaveCount(1);
  await expect(page.getByTestId('piece-card')).toContainText('Malaguena');
  await page.getByLabel('Search pieces').fill('');
  await page.getByRole('button', { name: 'flamenco' }).click();
  await expect(page.getByTestId('piece-card')).toHaveCount(1);
});

test('a setlist collects pieces in order and is saved to GitHub', async ({ page }) => {
  await createPiece(page, 'Romanza', { pdf: false });
  await openLibrary(page);
  page.once('dialog', (d) => void d.accept('Warm-ups'));
  await page.getByTestId('new-setlist').click();
  await expect(page.getByRole('heading', { name: 'Warm-ups' })).toBeVisible();

  await page.goto('/piece/romanza');
  await page.getByText(strings.piece.sections.tags).click();
  await page.getByRole('checkbox', { name: 'Warm-ups' }).check();

  await openLibrary(page);
  await page.getByRole('button', { name: /Warm-ups/ }).click();
  await expect(page.getByTestId('piece-card')).toHaveCount(1);
  const setlists = JSON.parse(
    await eventuallyInRemote('setlists.json', (t) => t.includes('romanza')),
  ) as {
    setlists: { name: string; pieceIds: string[] }[];
  };
  expect(setlists.setlists[0]).toMatchObject({ name: 'Warm-ups', pieceIds: ['romanza'] });
});

const cardTitles = (page: Page) => page.getByTestId('piece-card').locator('h3').allTextContents();

test('sorts are remembered, drawing counts as an edit, and pins stay on top', async ({ page }) => {
  await createPiece(page, 'Zebra Waltz', { tags: 'sortcheck', pdf: false });
  const apple = await createPiece(page, 'Apple Etude', { tags: 'sortcheck' });
  await createPiece(page, 'Mango Rag', { tags: 'sortcheck', pdf: false });
  await openLibrary(page);
  await page.getByRole('button', { name: 'sortcheck' }).click();
  await expect(page.getByTestId('piece-card')).toHaveCount(3);
  expect(await cardTitles(page)).toEqual(['Apple Etude', 'Mango Rag', 'Zebra Waltz']);

  const sort = page.getByLabel('Sort pieces');
  await sort.selectOption({ label: strings.library.sorts.added });
  await expect.poll(() => cardTitles(page)).toEqual(['Mango Rag', 'Apple Etude', 'Zebra Waltz']);
  await expect(page.getByTestId('piece-when').first()).toHaveText(
    /^🆕 Added (just now|\d+ min ago)$/,
  );
  await page.getByRole('button', { name: 'Reverse order' }).click();
  await expect.poll(() => cardTitles(page)).toEqual(['Zebra Waltz', 'Apple Etude', 'Mango Rag']);

  await page.reload();
  await openLibrary(page);
  await page.getByRole('button', { name: 'sortcheck' }).click();
  await expect(sort).toHaveValue('added');
  await expect(page.getByRole('button', { name: 'Reverse order' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(() => cardTitles(page)).toEqual(['Zebra Waltz', 'Apple Etude', 'Mango Rag']);

  const res = await page.request.patch(`/api/pieces/${apple}/annotations/apple-etude.pdf`, {
    data: {
      version: 1,
      put: {
        '1': [{ kind: 'stamp', id: 's1', colour: '#ff0000', glyph: '1', x: 50, y: 50, size: 18 }],
      },
      remove: [],
    },
  });
  expect(res.ok()).toBe(true);
  await openLibrary(page);
  await page.getByRole('button', { name: 'sortcheck' }).click();
  await sort.selectOption({ label: strings.library.sorts.edited });
  await expect.poll(() => cardTitles(page)).toEqual(['Apple Etude', 'Mango Rag', 'Zebra Waltz']);

  await sort.selectOption({ label: strings.library.sorts.title });
  await page.getByRole('button', { name: 'Pin Zebra Waltz' }).click();
  await expect.poll(() => cardTitles(page)).toEqual(['Zebra Waltz', 'Apple Etude', 'Mango Rag']);
  await expect(page.getByRole('button', { name: 'Unpin Zebra Waltz' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const json = await eventuallyInRemote('pieces/zebra-waltz/piece.json', (t) =>
    t.includes('"pinned": true'),
  );
  expect(JSON.parse(json)).toMatchObject({ pinned: true });
  expect(remoteLog().join('\n')).toContain("Pin 'Zebra Waltz'");

  await page.reload();
  await openLibrary(page);
  await page.getByRole('button', { name: 'sortcheck' }).click();
  await expect.poll(() => cardTitles(page)).toEqual(['Zebra Waltz', 'Apple Etude', 'Mango Rag']);
});

test('the Continue row and Recently opened follow the pieces you open', async ({ page }) => {
  await createPiece(page, 'Opened First', { tags: 'opencheck', pdf: false });
  await createPiece(page, 'Opened Second', { tags: 'opencheck', pdf: false });
  await openLibrary(page);
  const continueRow = page.getByRole('region', { name: 'Continue where you left off' });
  await expect(continueRow.getByTestId('continue-item').first()).toContainText('Opened Second');

  await page
    .getByTestId('piece-card')
    .filter({ hasText: 'Opened First' })
    .getByRole('link')
    .click();
  await expect(page.getByTestId('piece-title')).toHaveText('Opened First');
  await page.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true }).click();
  await expect(continueRow.getByTestId('continue-item').first()).toContainText('Opened First');
  await expect(continueRow.getByTestId('continue-item').first()).toContainText('just now');

  await page.getByRole('button', { name: 'opencheck' }).click();
  await expect(continueRow).toHaveCount(0);
  await page.getByLabel('Sort pieces').selectOption({ label: strings.library.sorts.opened });
  await expect.poll(() => cardTitles(page)).toEqual(['Opened First', 'Opened Second']);
});

test('practice badges, Needs practice, and Pick for me favour neglected pieces', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  const old = await createPiece(page, 'Old Tango', { tags: 'practicecheck', pdf: false });
  const fresh = await createPiece(page, 'Fresh Jig', { tags: 'practicecheck', pdf: false });
  await createPiece(page, 'Never Reel', { tags: 'practicecheck', pdf: false });
  const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString();
  for (const [pieceId, startedAt] of [
    [old, daysAgo(30)],
    [fresh, daysAgo(0)],
  ] as const) {
    const res = await page.request.post('/api/sessions', {
      data: { pieceId, startedAt, durationSec: 600, bpm: null, note: '' },
    });
    expect(res.status()).toBe(201);
  }

  await openLibrary(page);
  await page.getByRole('button', { name: 'practicecheck' }).click();
  await page.getByLabel('Sort pieces').selectOption({ label: strings.library.sorts.neglected });
  await expect.poll(() => cardTitles(page)).toEqual(['Never Reel', 'Old Tango', 'Fresh Jig']);
  const practice = page.getByTestId('piece-practice');
  await expect(practice.nth(0)).toHaveText(strings.library.notPractised);
  await expect(practice.nth(1)).toHaveText('🕘 Practised 4 weeks ago · ⏱ 10 min');
  await expect(practice.nth(2)).toContainText('· ⏱ 10 min');

  await page.getByTestId('pick-for-me').click();
  await expect(page).toHaveURL(/\/piece\/never-reel$/);
});

test('searching ranks by best match and pauses the sort', async ({ page }) => {
  await createPiece(page, 'Searchable Sonata', { pdf: false });
  await openLibrary(page);
  await page.getByLabel('Search pieces').fill('searchable');
  await expect(page.getByLabel('Sort pieces')).toBeDisabled();
  await expect(page.getByText('Best match first while searching')).toBeVisible();
  await expect(page.getByTestId('piece-card')).toHaveCount(1);
});

test('Practise today suggests a slow hard bit, opens its loop in Play-along, and can be set aside for the day', async ({
  page,
}) => {
  const id = await createPiece(page, 'Today Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Today Waltz.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const saved = await page.request.put(`/api/pieces/${id}/hard-bits/today-waltz.mscz`, {
    data: [{ id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0.2 }],
  });
  expect(saved.status()).toBe(200);

  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  const item = page.getByTestId('today-item').filter({ hasText: 'Today Waltz' });
  await expect(item).toHaveText(/^📌 ‘Opening’ in Today Waltz: best 20%/);
  await expect(page.getByTestId('today')).toContainText(strings.library.today.title);

  await item.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(
    page.getByTestId('hard-bit').getByRole('button', { name: 'Opening', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  await openLibrary(page);
  await expect(item).toHaveCount(1);
  await item.getByTestId('today-done').click();
  await expect(item).toHaveCount(0);
  await untilTodayIsRanked(page, () => page.reload());
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect(page.getByTestId('today-item').filter({ hasText: 'Today Waltz' })).toHaveCount(0);
});

test('playing a hard bit’s loop notes the try, so Practise today rests it for a day', async ({
  page,
}) => {
  const id = await createPiece(page, 'Tried Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Tried Waltz.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.request.put(`/api/pieces/${id}/hard-bits/tried-waltz.mscz`, {
    data: [{ id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0.3 }],
  });

  await onlyTheseInToday(page, [id]);
  await openLibrary(page);
  const item = page.getByTestId('today-item').filter({ hasText: 'Tried Waltz' });
  await item.getByRole('link').click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect
    .poll(() =>
      page.evaluate(
        (prefix) =>
          Object.keys(
            (
              JSON.parse(localStorage.getItem('pcaa.resume.v2') ?? '{}') as {
                bitsTried?: Record<string, unknown>;
              }
            ).bitsTried ?? {},
          )
            .filter((key) => key.startsWith(prefix))
            .join(),
        `${id}/`,
      ),
    )
    .toBe(`${id}/tried-waltz.mscz/b1`);
  await page.getByTestId('playalong-play').click();

  await untilTodayIsRanked(page, () => openLibrary(page));
  await expect(page.getByTestId('piece-card').first()).toBeVisible();
  await expect(item).toHaveCount(0);
});

test('a file that cannot be removed says why in its row, stays, and can be tried again', async ({
  page,
}) => {
  const id = await createPiece(page, 'Stuck File');
  await page.getByText(strings.piece.sections.files).click();
  const files = page.locator('.file-list');
  await expect(files.locator('li')).toHaveCount(1);
  await page.route(`**/api/pieces/${id}/files/*`, (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'disk full' }),
        })
      : route.fallback(),
  );

  page.once('dialog', (dialog) => void dialog.accept());
  await files.getByRole('button', { name: /^Remove / }).click();
  await expect(page.getByTestId('file-remove-error')).toHaveText(
    /^❌ Could not remove .*disk full/,
  );
  await expect(files.locator('li')).toHaveCount(1);
  await expect(files.getByRole('button', { name: /^Remove / })).toBeEnabled();

  await page.unroute(`**/api/pieces/${id}/files/*`);
  page.once('dialog', (dialog) => void dialog.accept());
  await files.getByRole('button', { name: /^Remove / }).click();
  await expect(files.locator('li')).toHaveCount(0);
  await expect(page.getByTestId('file-remove-error')).toHaveCount(0);
});

test('✕ on a file names what goes with it and nothing it does not have, and a no keeps it all', async ({
  page,
}) => {
  const id = await createPiece(page, 'Leaving Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Leaving Waltz.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('upload-track').setInputFiles(toneFile('Leaving Track.wav'));

  const music = 'leaving-waltz.mscz';
  const track = 'leaving-track.wav';
  const url = `/api/pieces/${id}`;
  await expect
    .poll(async () => {
      const piece = (await (await page.request.get(url)).json()) as {
        tracks: { file: string }[];
      };
      return piece.tracks.map((t) => t.file);
    })
    .toEqual([track]);
  const saves = [
    await page.request.put(`${url}/hands/${music}`, {
      data: { notes: [{ note: 's0m0t0p76', hand: 'left' }], label: 'E5 in bar 1' },
    }),
    await page.request.put(`${url}/hard-bits/${music}`, {
      data: [{ id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0.3 }],
    }),
    await page.request.post(`${url}/loops/${track}`, {
      data: { id: 'l1', name: 'Intro', startSec: 0, endSec: 2, rate: 1 },
    }),
  ];
  expect(saves.map((r) => r.status())).toEqual([200, 200, 200]);

  await page.getByText(strings.piece.sections.files).click();
  const files = page.locator('.file-list').last();
  await expect(files.locator('li')).toHaveCount(2);
  const press = async (name: string, accept: boolean): Promise<string> => {
    const asked = page.waitForEvent('dialog').then(async (dialog) => {
      const question = dialog.message();
      await (accept ? dialog.accept() : dialog.dismiss());
      return question;
    });
    await files.getByRole('button', { name: `Remove ${name}` }).click();
    return asked;
  };

  const aboutMusic = await press('Leaving Waltz', false);
  expect(aboutMusic).toContain('hand moves');
  expect(aboutMusic).toContain('1 hard bit');
  expect(aboutMusic).not.toMatch(/drawing|fingering|loop/);
  await expect(files.locator('li')).toHaveCount(2);
  const kept = await page.request.get(`${url}/hands`);
  expect(await kept.json()).toEqual({ files: { [music]: { s0m0t0p76: 'left' } } });

  const aboutTrack = await press('Leaving Track', true);
  expect(aboutTrack).toContain('1 saved loop');
  expect(aboutTrack).not.toMatch(/drawing|hard bit|hand moves/);
  await expect(files.locator('li')).toHaveCount(1);
  const loops = await page.request.get(`${url}/loops`);
  expect(await loops.json()).toEqual({ tracks: {} });
});
