import { expect, test, type Page } from '@playwright/test';
import {
  createPiece,
  eventuallyInRemote,
  putMetronome,
  storedMetronome,
  type StoredMetronome,
} from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const FAST_BARS: StoredMetronome = {
  bpm: 240,
  beatsPerBar: 2,
  subdivision: 1,
  accentFirstBeat: true,
  trainer: { enabled: false, stepBpm: 10, everyBars: 1, maxBpm: 160 },
  sound: 'click',
  groove: 'rock',
  gap: { enabled: false, play: 2, mute: 2 },
};
const DEFAULT_BARS: StoredMetronome = { ...FAST_BARS, bpm: 80, beatsPerBar: 4 };

const scroller = (page: Page) => page.getByTestId('score-scroller');
const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);
const toggle = (page: Page) => page.getByTestId('turn-by-bars');
const metronome = (page: Page) =>
  page.getByTestId('dock-metronome').getByTestId('metronome-toggle');

const pageTop = (page: Page, number: number) =>
  page
    .locator(`.page[data-page="${String(number)}"]`)
    .evaluate((el) => (el as HTMLElement).offsetTop);

async function setBars(page: Page, id: string, file: string, bars: Record<number, number>) {
  for (const [number, count] of Object.entries(bars)) {
    const res = await page.request.put(`/api/pieces/${id}/page-bars/${file}/${number}`, {
      data: { bars: count },
    });
    expect(res.status()).toBe(200);
  }
}

async function open(page: Page, title: string): Promise<{ id: string; file: string }> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await createPiece(page, title);
  await expect(page.locator('.page')).toHaveCount(3);
  return { id, file: `${title.toLowerCase().replace(/ /g, '-')}.pdf` };
}

async function savedChoice(page: Page, id: string, on: boolean): Promise<void> {
  await expect
    .poll(
      async () => {
        const state = (await (await page.request.get('/api/resume')).json()) as {
          turnByBars?: Record<string, { on: boolean }>;
        };
        return state.turnByBars?.[id]?.on ?? false;
      },
      { timeout: 15_000, message: `waiting for the server to hold turn by bars ${String(on)}` },
    )
    .toBe(on);
}

test('the bars of each page are set on the page, saved one page at a time, and the choice is kept for the piece', async ({
  page,
}) => {
  const { id, file } = await open(page, 'Bars Etude');
  await expect(toggle(page)).toHaveText(strings.turnBars.toggle);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('page-bars-input-1')).toHaveCount(0);

  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  const first = page.getByTestId('page-bars-input-1');
  await expect(first).toBeVisible();
  await expect(page.getByTestId('page-bars-input-3')).toBeVisible();

  const heights = (await page.locator('.page').first().boundingBox())?.height ?? -1;
  await first.fill('8');
  await first.press('Enter');
  await expect(page.getByTestId('page-bars-status-1')).toHaveText(strings.turnBars.saved);
  expect((await page.locator('.page').first().boundingBox())?.height).toBe(heights);
  await eventuallyInRemote(`pieces/${id}/piece.json`, (t) =>
    new RegExp(`"${file}":\\s*\\{\\s*"1":\\s*8\\b`).test(t),
  );

  const second = page.getByTestId('page-bars-input-2');
  await second.fill('0');
  await second.blur();
  await expect(page.getByTestId('page-bars-status-2')).toHaveText(strings.turnBars.invalid);
  await expect(second).toHaveValue('');
  await second.fill('16');
  await second.blur();
  await expect(page.getByTestId('page-bars-status-2')).toHaveText(strings.turnBars.saved);

  const stored = (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
    pageBars?: Record<string, Record<string, number>>;
  };
  expect(stored.pageBars).toEqual({ [file]: { '1': 8, '2': 16 } });

  await first.fill('');
  await first.blur();
  await expect(page.getByTestId('page-bars-status-1')).toHaveText(strings.turnBars.saved);
  expect(
    (
      (await (await page.request.get(`/api/pieces/${id}`)).json()) as {
        pageBars?: Record<string, Record<string, number>>;
      }
    ).pageBars,
  ).toEqual({ [file]: { '2': 16 } });

  await savedChoice(page, id, true);
  await page.reload();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('page-bars-input-2')).toHaveValue('16');
  await expect(page.getByTestId('page-bars-input-1')).toHaveValue('');
});

test('with the metronome running and Turn by bars on, the page turns by itself on the last beat of its last bar, counting down in the dock', async ({
  page,
}) => {
  const original = await storedMetronome(page);
  await putMetronome(page, FAST_BARS);
  try {
    const { id, file } = await open(page, 'Turn Etude');
    await setBars(page, id, file, { 1: 4, 2: 4 });
    await page.reload();
    await expect(page.locator('.page')).toHaveCount(3);
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('turn-countdown')).toHaveCount(0);
    expect(await scrollTop(page)).toBe(0);
    const tops = await Promise.all([2, 3].map((n) => pageTop(page, n)));

    await metronome(page).click();
    await expect(page.getByTestId('turn-countdown')).toContainText(/📖 Turn in [1-4] bars?/);
    await expect
      .poll(() => scrollTop(page), { timeout: 15_000, intervals: [50] })
      .toBeGreaterThanOrEqual((tops[0] ?? 0) - 30);
    expect(await scrollTop(page)).toBeLessThan((tops[1] ?? 0) - 100);

    await expect
      .poll(() => scrollTop(page), { timeout: 15_000, intervals: [50] })
      .toBeGreaterThanOrEqual((tops[1] ?? 0) - 30);
    await expect(page.getByTestId('turn-countdown')).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(await scrollTop(page)).toBeLessThanOrEqual((tops[1] ?? 0) + 30);
    await metronome(page).click();
    await expect(page.getByTestId('turn-countdown')).toHaveCount(0);
  } finally {
    await putMetronome(page, original ?? DEFAULT_BARS);
  }
});

test('turn by bars counts from the page that is on screen when the metronome starts', async ({
  page,
}) => {
  const original = await storedMetronome(page);
  await putMetronome(page, FAST_BARS);
  try {
    const { id, file } = await open(page, 'Turn Start');
    await setBars(page, id, file, { 1: 64, 2: 1 });
    await page.reload();
    await expect(page.locator('.page')).toHaveCount(3);
    await toggle(page).click();

    const secondTop = await pageTop(page, 2);
    await scroller(page).evaluate((el, top) => {
      el.scrollTo({ top: top - 24 });
    }, secondTop);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(secondTop - 60);
    const before = await scrollTop(page);

    await metronome(page).click();
    await expect(page.getByTestId('turn-countdown')).toContainText(/📖 Turn in 1 bar/);
    await expect.poll(() => scrollTop(page), { timeout: 10_000 }).toBeGreaterThan(before + 200);
    await metronome(page).click();
  } finally {
    await putMetronome(page, original ?? DEFAULT_BARS);
  }
});

test('with Turn by bars off, or a page with no bars set, the metronome never turns the page', async ({
  page,
}) => {
  const original = await storedMetronome(page);
  await putMetronome(page, FAST_BARS);
  try {
    const { id, file } = await open(page, 'Turn Off');
    await setBars(page, id, file, { 1: 1 });
    await page.reload();
    await expect(page.locator('.page')).toHaveCount(3);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');

    await metronome(page).click();
    await expect(page.getByTestId('turn-countdown')).toHaveCount(0);
    await page.waitForTimeout(2500);
    expect(await scrollTop(page)).toBe(0);
    await metronome(page).click();

    await setBars(page, id, file, { 2: 1 });
    await page.reload();
    await expect(page.locator('.page')).toHaveCount(3);
    await page.getByTestId('turn-by-bars').click();
    await page.getByTestId('page-bars-input-1').fill('');
    await page.getByTestId('page-bars-input-1').blur();
    await expect(page.getByTestId('page-bars-status-1')).toHaveText(strings.turnBars.saved);
    await metronome(page).click();
    await expect(page.getByTestId('turn-countdown')).toHaveText(strings.turnBars.unset(1));
    await page.waitForTimeout(2500);
    expect(await scrollTop(page)).toBe(0);
    await metronome(page).click();
  } finally {
    await putMetronome(page, original ?? DEFAULT_BARS);
  }
});
