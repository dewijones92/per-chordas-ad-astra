import { makeMusicXml, type FixtureScore } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { clickBar, createPiece } from './support/helpers.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const WARM_UP: FixtureScore = {
  title: 'Variation Warm-up',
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

async function open(page: Page, title: string): Promise<void> {
  await createPiece(page, title, { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Variation Warm-up.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(WARM_UP)),
  });
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toHaveAttribute('data-blocks', /60:/);
  await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  await page.getByTestId('playalong-countin').uncheck();
  const less = page.getByRole('button', { name: tips.playAlong.lookAheadLess });
  for (let i = 0; i < 4; i++) if (await less.isEnabled()) await less.click();
}

async function settled(page: Page): Promise<void> {
  const canvas = page.getByTestId('playalong-canvas');
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(300);
      const now = JSON.stringify([
        await canvas.boundingBox(),
        await canvas.getAttribute('data-bars'),
        await canvas.getAttribute('data-blocks'),
      ]);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

async function gapBetweenFirstTwo(page: Page): Promise<number> {
  await settled(page);
  const blocks = (await page.getByTestId('playalong-canvas').getAttribute('data-blocks')) ?? '';
  const yOf = (pitch: number): number => {
    const hit = blocks
      .split(' ')
      .map((b) => b.split(':').map(Number))
      .find(([p]) => p === pitch);
    if (!hit) throw new Error(`no block for ${String(pitch)} in "${blocks}"`);
    return hit[2] ?? 0;
  };
  return yOf(60) - yOf(62);
}

const ROWS = ['playalong-loop-row', 'hard-bits', 'playalong-piece-row', 'playalong-show-row'];

async function layout(page: Page): Promise<{ heights: (number | null)[]; canvasTop: number }> {
  const heights = await Promise.all(
    ROWS.map(async (id) => (await page.getByTestId(id).boundingBox())?.height ?? null),
  );
  const canvasTop = (await page.getByTestId('playalong-canvas').boundingBox())?.y ?? -1;
  return { heights, canvasTop };
}

test('the falling notes follow the rhythm chosen, the bar lines stay where they were, nothing above the score moves, and it is remembered', async ({
  page,
}) => {
  await open(page, 'Variation Falling');
  const select = page.getByTestId('playalong-variation');
  const canvas = page.getByTestId('playalong-canvas');
  await expect(select).toHaveValue('off');
  await expect(select).toHaveAttribute('data-pairs', '0');
  await expect(page.getByTestId('playalong-variation-note')).toHaveCount(0);
  const written = await gapBetweenFirstTwo(page);
  expect(written).toBeGreaterThan(10);
  const barsWritten = await canvas.getAttribute('data-bars');
  const before = await layout(page);

  await select.selectOption('longShort');
  await expect(select).toHaveAttribute('data-pairs', '2');
  await expect(page.getByTestId('playalong-variation-note')).toHaveText(
    strings.playAlong.variationNoBest,
  );
  await expect.poll(() => gapBetweenFirstTwo(page)).toBeGreaterThan(written * 1.3);
  expect(await gapBetweenFirstTwo(page)).toBeLessThan(written * 1.7);
  expect(await canvas.getAttribute('data-bars')).toBe(barsWritten);
  expect(await layout(page)).toEqual(before);

  await select.selectOption('shortLong');
  await expect.poll(() => gapBetweenFirstTwo(page)).toBeLessThan(written * 0.7);
  expect(await gapBetweenFirstTwo(page)).toBeGreaterThan(written * 0.3);
  expect(await canvas.getAttribute('data-bars')).toBe(barsWritten);
  expect(await layout(page)).toEqual(before);

  await page.reload();
  await expect(page.getByTestId('playalong-variation')).toHaveValue('shortLong');
  await expect(page.getByTestId('playalong-variation-note')).toBeVisible();

  await page.getByTestId('playalong-variation').selectOption('off');
  await expect(page.getByTestId('playalong-variation-note')).toHaveCount(0);
  await expect.poll(() => gapBetweenFirstTwo(page)).toBeCloseTo(written, -1);
});

test('a pass played in a varied rhythm counts on the ribbon but never raises the best speed of a hard bit', async ({
  page,
}) => {
  await open(page, 'Variation Best');
  const best = page.getByTestId('hard-bit-best');
  const count = page.getByTestId('hard-bit-count');
  const play = page.getByTestId('playalong-play');

  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(best).toContainText('best 0%');
  await expect(best).not.toHaveAttribute('data-varied', 'true');

  await page.getByTestId('playalong-variation').selectOption('longShort');
  await expect(best).toHaveAttribute('data-varied', 'true');
  await expect(best).toHaveAttribute('title', tips.playAlong.variationNoBest);
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toContainText(strings.playAlong.ribbonCount(1), { timeout: 15_000 });
  await expect(best).toContainText('best 0%');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('playalong-variation').selectOption('off');
  await expect(best).not.toHaveAttribute('data-varied', 'true');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(best).toContainText('best 100%', { timeout: 15_000 });
  await play.click();
});
