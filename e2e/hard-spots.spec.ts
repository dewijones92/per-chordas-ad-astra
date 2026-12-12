import { expect, test, type Page } from '@playwright/test';
import { createPiece, eventuallyInRemote, openLibrary } from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

const NAME = 'Bars 17-32';

async function bookmarkOnPageThree(page: Page, id: string, file: string): Promise<void> {
  const saved = await page.request.post(`/api/pieces/${id}/bookmarks`, {
    data: { id: 'm1', name: NAME, score: file, page: 3, y: 10 },
  });
  expect(saved.status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId('plain-bookmark')).toContainText(NAME);
}

test('a bookmark given a target tempo shows in Practise today, opens the PDF at that spot, and records what I managed', async ({
  page,
}) => {
  const id = await createPiece(page, 'Spot Etude');
  await expect(page.locator('.page')).toHaveCount(3);
  await bookmarkOnPageThree(page, id, 'spot-etude.pdf');

  await openLibrary(page);
  await expect(page.getByTestId('today-item').filter({ hasText: 'Spot Etude' })).toHaveCount(0);

  await page.goto(`/piece/${id}`);
  page.once('dialog', (d) => void d.accept('5000'));
  await page.getByTestId('spot-target').click();
  await expect(page.getByTestId('spot-status')).toHaveText(strings.piece.tempoInvalid);
  await expect(page.getByTestId('plain-bookmark')).toHaveCount(1);

  page.once('dialog', (d) => void d.accept('100'));
  await page.getByTestId('spot-target').click();
  const spot = page.getByTestId('hard-spot');
  await expect(spot.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 0, 100));
  await expect(spot.getByTestId('spot-status')).toHaveText(strings.piece.spotSaved(NAME));
  const stored = JSON.parse(
    await eventuallyInRemote('pieces/spot-etude/piece.json', (t) => /"targetBpm":\s*100/.test(t)),
  ) as { bookmarks: { targetBpm?: number; bestBpm?: number }[] };
  expect(stored.bookmarks[0]).toMatchObject({ targetBpm: 100 });
  expect(stored.bookmarks[0]).not.toHaveProperty('bestBpm');

  await openLibrary(page);
  const item = page.getByTestId('today-item').filter({ hasText: 'Spot Etude' });
  await expect(item).toHaveText(
    /^📌 ‘Bars 17-32’ in Spot Etude: no best tempo yet, aiming for 100 bpm/,
  );

  await item.getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/piece/${id}$`));
  await expect(page.getByTestId('score-scroller')).toBeVisible();
  await expect
    .poll(() => page.getByTestId('score-scroller').evaluate((el) => el.scrollTop), {
      timeout: 8000,
    })
    .toBeGreaterThan(800);

  page.once('dialog', (d) => void d.accept('60'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 60, 100));
  await expect(page.getByTestId('spot-status')).toHaveText(strings.piece.spotSaved(NAME));
  await eventuallyInRemote('pieces/spot-etude/piece.json', (t) => /"bestBpm":\s*60/.test(t));
  const sessions = await page.request.get(`/api/sessions?pieceId=${id}`);
  expect(await sessions.json()).toEqual([]);

  await openLibrary(page);
  await expect(page.getByTestId('piece-card').first()).toBeVisible();
  await expect(page.getByTestId('today-item').filter({ hasText: 'Spot Etude' })).toHaveCount(0);

  await page.goto(`/piece/${id}`);
  page.once('dialog', (d) => void d.accept('90'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 90, 100));
  page.once('dialog', (d) => void d.accept('70'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-status')).toHaveText(strings.piece.spotNotFaster(NAME, 90));
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 90, 100));

  page.once('dialog', (d) => void d.accept(''));
  await page.getByTestId('spot-target').click();
  await expect(page.getByTestId('plain-bookmark')).toContainText(NAME);
  await expect(page.getByTestId('hard-spot')).toHaveCount(0);
});

test('a second person has their own best on a hard spot and sees none of the first person’s', async ({
  page,
  browser,
}) => {
  const id = await createPiece(page, 'Duo Etude');
  await bookmarkOnPageThree(page, id, 'duo-etude.pdf');
  const route = (leaf: string) => `/api/pieces/${id}/bookmarks/m1/${leaf}`;
  expect((await page.request.put(route('target'), { data: { targetBpm: 100 } })).status()).toBe(
    200,
  );
  expect((await page.request.put(route('best'), { data: { bpm: 80 } })).status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 80, 100));

  const hers = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-email': 'Partner.Name@example.com' },
  });
  const wife = await hers.newPage();
  await wife.goto(`/piece/${id}`);
  await expect(wife.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 0, 100));
  expect((await wife.request.put(route('best'), { data: { bpm: 45 } })).status()).toBe(200);
  await wife.reload();
  await expect(wife.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 45, 100));

  await page.reload();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 80, 100));
  await hers.close();
});

test('giving a bookmark a target tempo and recording a best never resizes the pages or the jump bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await createPiece(page, 'Spot Steady');
  await expect(page.locator('.page')).toHaveCount(3);
  const marks = ['Intro', 'Bars 9-16', NAME, 'Coda'].map((name, i) => ({
    id: `m${String(i + 1)}`,
    name,
    score: 'spot-steady.pdf',
    page: (i % 3) + 1,
    y: 10,
  }));
  for (const mark of marks) {
    const saved = await page.request.post(`/api/pieces/${id}/bookmarks`, { data: mark });
    expect(saved.status()).toBe(200);
  }
  await page.reload();
  await expect(page.getByTestId('plain-bookmark')).toHaveCount(4);
  await expect(page.locator('.page').first()).toBeVisible();

  const measure = async () => ({
    page: (await page.locator('.page').first().boundingBox())?.height ?? -1,
    bar: (await page.locator('.jump-bar').boundingBox())?.height ?? -1,
  });
  const before = await measure();
  expect(before.page).toBeGreaterThan(0);

  page.once('dialog', (d) => void d.accept('100'));
  await page
    .getByTestId('plain-bookmark')
    .filter({ hasText: NAME })
    .getByTestId('spot-target')
    .click();
  await expect(page.getByTestId('spot-status')).toHaveText(strings.piece.spotSaved(NAME));
  expect(await measure()).toEqual(before);

  page.once('dialog', (d) => void d.accept('70'));
  await page.getByTestId('spot-record').click();
  await expect(page.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 70, 100));
  expect(await measure()).toEqual(before);
});

interface StoredMetronome {
  bpm: number;
  beatsPerBar: number;
  subdivision: number;
  accentFirstBeat: boolean;
  trainer: { enabled: boolean; stepBpm: number; everyBars: number; maxBpm: number };
  sound: string;
  groove: string;
  gap: { enabled: boolean; play: number; mute: number };
}

const SHORT_BARS: StoredMetronome = {
  bpm: 80,
  beatsPerBar: 1,
  subdivision: 1,
  accentFirstBeat: true,
  trainer: { enabled: false, stepBpm: 10, everyBars: 1, maxBpm: 160 },
  sound: 'click',
  groove: 'rock',
  gap: { enabled: false, play: 2, mute: 2 },
};

async function storedMetronome(page: Page): Promise<StoredMetronome | null> {
  const response = await page.request.get('/api/settings');
  const file = (await response.json()) as { metronome?: StoredMetronome } | null;
  return file?.metronome ?? null;
}

async function putMetronome(page: Page, settings: StoredMetronome): Promise<void> {
  const saved = await page.request.put('/api/settings/metronome', {
    data: { settings, at: Date.now() },
  });
  expect(saved.status()).toBe(200);
}

test('a tempo ladder on a hard spot climbs from ten under the best to the target, and stopping it offers to record the tempo it reached', async ({
  page,
}) => {
  const id = await createPiece(page, 'Ladder Etude');
  await expect(page.locator('.page')).toHaveCount(3);
  await bookmarkOnPageThree(page, id, 'ladder-etude.pdf');
  const route = (leaf: string) => `/api/pieces/${id}/bookmarks/m1/${leaf}`;
  expect((await page.request.put(route('target'), { data: { targetBpm: 100 } })).status()).toBe(
    200,
  );
  expect((await page.request.put(route('best'), { data: { bpm: 80 } })).status()).toBe(200);
  const original = await storedMetronome(page);
  await putMetronome(page, SHORT_BARS);

  try {
    await page.goto(`/piece/${id}`);
    const spot = page.getByTestId('hard-spot');
    await expect(spot.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 80, 100));
    await expect(spot.getByTestId('spot-ladder-record')).toHaveCount(0);

    const ladder = spot.getByTestId('spot-ladder');
    await expect(ladder).toHaveText(strings.piece.ladder);
    await expect(ladder).toHaveAttribute('aria-pressed', 'false');
    await ladder.click();
    await expect(ladder).toHaveText(strings.piece.ladderStop);
    await expect(ladder).toHaveAttribute('aria-pressed', 'true');

    const now = spot.getByTestId('spot-ladder-now');
    await expect(now).toHaveAttribute('data-bpm', '70');
    await expect(now).toHaveText(strings.piece.ladderNow(70, 100));
    await expect
      .poll(async () => Number(await now.getAttribute('data-bpm')), { timeout: 20_000 })
      .toBeGreaterThan(80);
    expect(await storedMetronome(page)).toMatchObject({
      bpm: 80,
      trainer: { enabled: false },
    });

    await ladder.click();
    await expect(ladder).toHaveText(strings.piece.ladder);
    const record = spot.getByTestId('spot-ladder-record');
    await expect(record).toHaveText(/^🏆 Record \d+ bpm as best$/);
    const reached = Number(/\d+/.exec(await record.innerText())?.[0]);
    expect(reached).toBeGreaterThan(80);
    expect(reached).toBeLessThanOrEqual(100);
    await expect(record).toHaveText(strings.piece.ladderRecord(reached));
    await expect(spot.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 80, 100));
    await expect(spot.getByTestId('spot-status')).toHaveCount(0);

    await record.click();
    await expect(spot.getByTestId('spot-chip')).toHaveText(
      strings.piece.spotChip(NAME, reached, 100),
    );
    await expect(spot.getByTestId('spot-status')).toHaveText(strings.piece.spotSaved(NAME));
    await expect(record).toHaveCount(0);
    await eventuallyInRemote('pieces/ladder-etude/piece.json', (t) =>
      new RegExp(`"bestBpm":\\s*${String(reached)}\\b`).test(t),
    );
    expect(await storedMetronome(page)).toMatchObject({ bpm: 80, trainer: { enabled: false } });
  } finally {
    await putMetronome(page, original ?? { ...SHORT_BARS, beatsPerBar: 4 });
  }
});

test('a tempo ladder stopped no faster than the best says so and offers nothing to record', async ({
  page,
}) => {
  const id = await createPiece(page, 'Ladder Slow');
  await expect(page.locator('.page')).toHaveCount(3);
  await bookmarkOnPageThree(page, id, 'ladder-slow.pdf');
  const route = (leaf: string) => `/api/pieces/${id}/bookmarks/m1/${leaf}`;
  expect((await page.request.put(route('target'), { data: { targetBpm: 100 } })).status()).toBe(
    200,
  );
  expect((await page.request.put(route('best'), { data: { bpm: 95 } })).status()).toBe(200);
  const original = await storedMetronome(page);
  await putMetronome(page, {
    ...SHORT_BARS,
    trainer: { ...SHORT_BARS.trainer, everyBars: 64 },
  });

  try {
    await page.goto(`/piece/${id}`);
    const spot = page.getByTestId('hard-spot');
    const ladder = spot.getByTestId('spot-ladder');
    await ladder.click();
    await expect(spot.getByTestId('spot-ladder-now')).toHaveAttribute('data-bpm', '85');
    await ladder.click();

    await expect(spot.getByTestId('spot-ladder-stopped')).toHaveText(
      strings.piece.ladderStopped(85, 95),
    );
    await expect(spot.getByTestId('spot-ladder-record')).toHaveCount(0);
    await expect(spot.getByTestId('spot-chip')).toHaveText(strings.piece.spotChip(NAME, 95, 100));
  } finally {
    await putMetronome(page, original ?? { ...SHORT_BARS, beatsPerBar: 4 });
  }
});
