import { makeMusicXml, type FixtureScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece } from './support/helpers.ts';
import { strings, tips, units } from '../apps/web/src/strings.ts';
import { shortDay } from '../apps/web/src/ui/format-day.ts';

const WARM_UP: FixtureScore = {
  title: 'Cold Warm-up',
  tempo: 60,
  time: [4, 4],
  fifths: 0,
  parts: [{ name: 'Piano', staves: 1 }],
  measures: [0, 1].map(() => ({
    staves: [
      [
        { pitches: [60], dur: 'eighth' as const },
        { pitches: [62], dur: 'eighth' as const },
        { pitches: [64], dur: 'quarter' as const },
        { pitches: [65], dur: 'half' as const },
      ],
    ],
  })),
};

const BIT = { id: 'b1', name: 'Opening', from: 0, to: 0, fromBar: 1, toBar: 1, bestSpeed: 0 };

interface Cold {
  day: string;
  at: string;
  speed: number;
  hand?: string;
  clean?: boolean;
}

const percent = (value: number) => `${String(value)}${units.percent}`;
const cold = (day: string, speed: number, over: Partial<Cold> = {}): Cold => ({
  day,
  at: `${day}T09:30:00.000Z`,
  speed,
  ...over,
});

const play = (page: Page) => page.getByTestId('playalong-play');
const chip = (page: Page) => page.getByTestId('hard-bit-cold');

async function upload(page: Page, title: string): Promise<{ id: string; file: string }> {
  const id = await createPiece(page, title, { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(WARM_UP)),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const piece = (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
    music: { file: string }[];
  };
  const file = piece.music[0]?.file;
  if (!file) throw new Error('the piece has no music file');
  return { id, file };
}

async function withBit(page: Page, title: string): Promise<{ id: string; file: string }> {
  const made = await upload(page, title);
  const saved = await page.request.put(`/api/pieces/${made.id}/hard-bits/${made.file}`, {
    data: [BIT],
  });
  expect(saved.status()).toBe(200);
  return made;
}

async function putCold(
  page: Page,
  made: { id: string; file: string },
  body: Cold | Record<string, unknown>,
) {
  return page.request.put(`/api/pieces/${made.id}/hard-bits/${made.file}/${BIT.id}/cold`, {
    data: body,
  });
}

async function openBit(page: Page): Promise<void> {
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('hard-bit').getByRole('button', { name: BIT.name, exact: true }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
}

async function todayInBrowser(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  });
}

const ROWS = ['playalong-loop-row', 'hard-bits', 'playalong-piece-row', 'playalong-show-row'];

async function layout(page: Page): Promise<{ heights: (number | null)[]; canvasTop: number }> {
  const heights = await Promise.all(
    ROWS.map(async (id) => (await page.getByTestId(id).boundingBox())?.height ?? null),
  );
  const canvasTop = (await page.getByTestId('playalong-canvas').boundingBox())?.y ?? -1;
  return { heights, canvasTop };
}

async function stored(page: Page, made: { id: string; file: string }) {
  const body = (await (await page.request.get(`/api/pieces/${made.id}/hard-bits`)).json()) as {
    files: Record<string, { cold?: Cold; coldBy?: unknown }[]>;
  };
  return body.files[made.file]?.[0];
}

type AtPassEnd = 'press the key' | 'pause';

function atNextPassEnd(page: Page, action: AtPassEnd): Promise<void> {
  return page.evaluate(
    (what) =>
      new Promise<void>((resolve, reject) => {
        const el = document.querySelector('[data-testid="selfcheck-panel"]');
        if (!el) {
          reject(new Error('no self-check panel'));
          return;
        }
        const before = el.getAttribute('data-passes');
        const watch = new MutationObserver(() => {
          if (el.getAttribute('data-passes') === before) return;
          watch.disconnect();
          if (what === 'press the key')
            document.dispatchEvent(new KeyboardEvent('keydown', { key: ';', bubbles: true }));
          else document.querySelector<HTMLElement>('[data-testid="playalong-play"]')?.click();
          resolve();
        });
        watch.observe(el, { attributes: true, attributeFilter: ['data-passes'] });
        setTimeout(() => {
          watch.disconnect();
          reject(new Error('no pass ended in time'));
        }, 25_000);
      }),
    action,
  );
}

test('the first whole pass of a day replaces yesterday’s cold try inside the hard-bit chip, and a second pass the same day does not', async ({
  page,
}) => {
  const made = await withBit(page, 'Cold Plain');
  const old = await putCold(page, made, cold('2020-01-01', 0.3));
  expect(old.status()).toBe(200);
  await openBit(page);

  const best = page.getByTestId('hard-bit-best');
  await expect(chip(page)).toHaveCount(1);
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(30)));
  await expect(chip(page)).toHaveAttribute('data-day', '2020-01-01');
  await expect(chip(page)).toHaveAttribute('title', new RegExp(shortDay('2020-01-01')));
  await expect(page.getByTestId('hard-bit').getByTestId('hard-bit-cold')).toHaveCount(1);
  await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  const before = await layout(page);

  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(100)), { timeout: 20_000 });
  const today = await todayInBrowser(page);
  await expect(chip(page)).toHaveAttribute('data-day', today);
  await expect(chip(page)).toHaveAttribute('data-speed', '1');
  await expect(chip(page)).toHaveAttribute('data-clean', 'unknown');
  await expect(best).toContainText('best 100%');
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');

  expect(await layout(page)).toEqual(before);
  await expect
    .poll(async () => (await stored(page, made))?.cold)
    .toMatchObject({ day: today, speed: 1, hand: 'both' });
  expect((await stored(page, made))?.cold).not.toHaveProperty('clean');

  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  const skipped = page.waitForEvent('console', {
    predicate: (message) => message.text().includes('dewidebug hard bit cold try not recorded'),
    timeout: 30_000,
  });
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await skipped;
  await play(page).click();
  await expect(chip(page)).toHaveAttribute('data-speed', '1');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(100)));
  expect((await stored(page, made))?.cold?.speed).toBe(1);
});

test('a pass in a varied rhythm is never the cold try, and the next whole pass the same day still can be', async ({
  page,
}) => {
  await withBit(page, 'Cold Varied');
  await openBit(page);
  const best = page.getByTestId('hard-bit-best');
  const count = page.getByTestId('hard-bit-count');
  await expect(chip(page)).toHaveCount(0);

  await page.getByTestId('playalong-variation').selectOption('longShort');
  await expect(best).toHaveAttribute('data-varied', 'true');
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toContainText(strings.playAlong.ribbonCount(1), { timeout: 20_000 });
  await expect(chip(page)).toHaveCount(0);
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('playalong-variation').selectOption('off');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(100)), { timeout: 20_000 });
  await play(page).click();
});

test('Self-check records a clean first pass with a tick, and a later pass marked wrong the same day does not change it', async ({
  page,
}) => {
  const made = await withBit(page, 'Cold Self Check');
  await openBit(page);
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByTestId('playalong-selfcheck').click();
  await expect(page.getByTestId('selfcheck-panel')).toBeVisible();
  const panel = page.getByTestId('selfcheck-panel');

  const keyed = atNextPassEnd(page, 'press the key');
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await keyed;
  const paused = atNextPassEnd(page, 'pause');
  await expect(panel).toHaveAttribute('data-last', 'clean');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(50), true));
  await expect(chip(page)).toHaveAttribute('data-clean', 'true');

  await paused;
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel).toHaveAttribute('data-last', 'wrong');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(50), true));
  await expect(chip(page)).toHaveAttribute('data-clean', 'true');
  await expect(chip(page)).toHaveAttribute('title', /and clean/);
  await expect
    .poll(async () => (await stored(page, made))?.cold)
    .toMatchObject({
      speed: 0.5,
      clean: true,
    });
});

test('Self-check records a first pass you marked wrong with a cross', async ({ page }) => {
  const made = await withBit(page, 'Cold Marked');
  await openBit(page);
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByTestId('playalong-selfcheck').click();
  await expect(page.getByTestId('selfcheck-panel')).toBeVisible();

  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => {
      await page.keyboard.press(';');
      return Number(await page.getByTestId('selfcheck-panel').getAttribute('data-marks'));
    })
    .toBeGreaterThan(0);
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(50), false), {
    timeout: 20_000,
  });
  await expect(chip(page)).toHaveAttribute('data-clean', 'false');
  await expect(chip(page)).toHaveAttribute('title', /and not clean/);
  await play(page).click();
  await expect
    .poll(async () => (await stored(page, made))?.cold)
    .toMatchObject({
      speed: 0.5,
      clean: false,
    });
});

test('the server keeps one cold try per bit per person and per day, and a second person has their own', async ({
  page,
  browser,
}) => {
  const made = await withBit(page, 'Cold People');
  const url = `/api/pieces/${made.id}/hard-bits/${made.file}/${BIT.id}/cold`;

  expect((await putCold(page, made, cold('2020-01-01', 0.3))).status()).toBe(200);
  expect((await stored(page, made))?.cold?.speed).toBe(0.3);
  await putCold(page, made, cold('2020-01-01', 0.9));
  await putCold(page, made, cold('2019-12-31', 0.9));
  expect((await stored(page, made))?.cold).toMatchObject({ day: '2020-01-01', speed: 0.3 });
  await putCold(page, made, cold('2020-01-02', 0.5, { hand: 'right', clean: true }));
  expect((await stored(page, made))?.cold).toMatchObject({
    day: '2020-01-02',
    speed: 0.5,
    hand: 'right',
    clean: true,
  });
  expect((await putCold(page, made, { day: 'yesterday', at: 'now', speed: 0.5 })).status()).toBe(
    400,
  );
  expect((await putCold(page, made, cold('2020-01-03', 0))).status()).toBe(400);
  const ghost = await page.request.put(url.replace('/b1/', '/ghost/'), {
    data: cold('2020-01-03', 0.5),
  });
  expect(ghost.status()).toBe(404);

  await page.reload();
  await expect(chip(page)).toHaveText(strings.playAlong.cold(units.bestRight(50), true));

  const hers = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const wife = await hers.newPage();
  await wife.goto(`/piece/${made.id}`);
  await expect(wife.getByTestId('hard-bit')).toContainText(BIT.name);
  await expect(wife.getByTestId('hard-bit-cold')).toHaveCount(0);
  const hersPut = await wife.request.put(url, { data: cold('2020-01-01', 0.4) });
  expect(hersPut.status()).toBe(200);
  const hersBody = (await hersPut.json()) as { files: Record<string, object[]> };
  expect(hersBody.files[made.file]?.[0]).toMatchObject({ cold: { speed: 0.4 } });
  expect(hersBody.files[made.file]?.[0]).not.toHaveProperty('coldBy');
  await wife.reload();
  await expect(wife.getByTestId('hard-bit-cold')).toHaveText(strings.playAlong.cold(percent(40)));

  await page.reload();
  await expect(chip(page)).toHaveText(strings.playAlong.cold(units.bestRight(50), true));
  expect(await stored(page, made)).not.toHaveProperty('coldBy');
  await hers.close();
});

test('in the Both view with three hard bits, the first pass of the day shows the cold try without moving any row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await createPiece(page, 'Cold Split');
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Cold Split.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(WARM_UP)),
  });
  await expect(page.locator('[data-piece-view="split"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const piece = (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
    music: { file: string }[];
  };
  const file = piece.music[0]?.file ?? '';
  const saved = await page.request.put(`/api/pieces/${id}/hard-bits/${file}`, {
    data: [
      BIT,
      { ...BIT, id: 'b2', name: 'Second bar', from: 1, to: 1, fromBar: 2, toBar: 2, bestSpeed: 1 },
      { ...BIT, id: 'b3', name: 'Both bars', to: 1, toBar: 2, bestSpeed: 1 },
    ],
  });
  expect(saved.status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('hard-bit')).toHaveCount(3);
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('hard-bit').getByRole('button', { name: BIT.name, exact: true }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect(page.locator('.page').first()).toBeVisible();
  if ((await page.getByTestId('notation-frame').count()) > 0) {
    await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  }
  await expect(chip(page)).toHaveCount(0);
  const before = await layout(page);

  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page)).toHaveText(strings.playAlong.cold(percent(100)), { timeout: 20_000 });
  expect(await layout(page)).toEqual(before);
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await layout(page)).toEqual(before);
});

test('a hard-bit save that fails shows a cross on the hard-bits row without moving it, and clears once a save works', async ({
  page,
}) => {
  await withBit(page, 'Cold Failing');
  await openBit(page);
  const row = page.getByTestId('hard-bits');
  const height = (await row.boundingBox())?.height ?? -1;
  await page.route('**/hard-bits/**', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.fulfill({ status: 500 }),
  );
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: tips.playAlong.forget(BIT.name) }).click();
  await expect(page.getByTestId('hard-bits-write-error')).toBeVisible();
  await expect(page.getByTestId('hard-bits-write-error')).toHaveText(
    strings.playAlong.hardBitsNotSaved,
  );
  expect((await row.boundingBox())?.height).toBe(height);
  await page.unroute('**/hard-bits/**');
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  page.once('dialog', (d) => void d.accept());
  await page
    .getByTestId('hard-bit')
    .getByRole('button', { name: tips.playAlong.forget(BIT.name) })
    .click();
  await expect(page.getByTestId('hard-bits-write-error')).toHaveCount(0);
  await expect(page.getByTestId('hard-bit')).toHaveCount(0);
});
