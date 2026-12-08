import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { barYs, createPiece } from './support/helpers.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const RIBBON_KEY = '0.1-1.2x2';
const RIBBON_ROW_Y = 30 + 2 + 5;
const KEY_PATTERN = RIBBON_KEY.replaceAll('.', '\\.');
const entryPattern = (passes: string) =>
  new RegExp(`^${KEY_PATTERN}:0:7\\.3:36\\.7:${passes}:(solid|hollow)$`);

type LoopedOnServer = Record<string, Record<string, { passes: number; top: number; last: number }>>;

async function loopedOnServer(page: Page, pieceId: string): Promise<LoopedOnServer> {
  const res = await page.request.get('/api/resume');
  const all = ((await res.json()) as { looped?: LoopedOnServer }).looped ?? {};
  return Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(`${pieceId}/`)));
}

async function ribbonPasses(page: Page): Promise<number> {
  const text = (await page.getByTestId('playalong-bars').getAttribute('data-ribbons')) ?? '';
  const match = entryPattern('(\\d+)').exec(text);
  return match ? Number(match[1]) : 0;
}

async function settled(page: Page) {
  const canvas = page.getByTestId('playalong-canvas');
  await canvas.scrollIntoViewIfNeeded();
  let last = '';
  await expect
    .poll(async () => {
      await page.waitForTimeout(300);
      const now = JSON.stringify([
        await canvas.boundingBox(),
        await canvas.getAttribute('data-bars'),
      ]);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const ys = await barYs(page);
  return { box, ys };
}

test('a stretch you loop gets a ribbon on the bar strip that counts whole rounds, is kept for you, and loops it again when clicked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pieceId = await createPiece(page, 'Loop Ribbons', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Fixture Waltz.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
  });
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toHaveAttribute('data-blocks', /71:/);
  for (let i = 0; i < 3; i++)
    await page.getByRole('button', { name: tips.playAlong.lookAheadMore }).click();
  const strip = page.getByTestId('playalong-bars');
  const loop = page.getByTestId('playalong-loop');
  const beatsLabel = strings.playAlong.loopBeats(1, 2, 2, 2);

  const showRow = page.getByTestId('playalong-show-row');
  await expect(page.getByTestId('playalong-ribbons')).toBeChecked();
  const sharesALine = await showRow.evaluate((row) => {
    const children = Array.from(row.children).filter(
      (child) => (child as HTMLElement).offsetParent !== null,
    );
    const own = children.find((child) => child.querySelector('[data-testid="playalong-ribbons"]'));
    if (!own) return false;
    const top = own.getBoundingClientRect().top;
    return children.some(
      (child) => child !== own && Math.abs(child.getBoundingClientRect().top - top) < 7,
    );
  });
  expect(sharesALine, 'the Ribbons box adds no line of its own to the Show row').toBe(true);

  await expect(strip).toHaveAttribute('data-ribbons', '');
  await expect(strip).toHaveAttribute('data-ribbons-hidden', '0');
  expect((await strip.boundingBox())?.height).toBe(54);

  const edge = async () => {
    const { box, ys } = await settled(page);
    return { box, at: (b: number) => box.y + (ys.get(b) ?? Number.NaN) };
  };
  await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  let { box, at } = await edge();
  const half = (at(0) - at(1)) / 2;
  await page.mouse.move(box.x + 10, at(0) + half - 3);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, at(1) - half + 3, { steps: 6 });
  await page.mouse.up();
  await expect(loop).toContainText(strings.playAlong.loopBars('1', '2'));
  ({ box, at } = await edge());
  await page.mouse.move(box.x + 10, at(0));
  await page.mouse.down();
  await page.mouse.move(box.x + 10, (at(0) + at(1)) / 2, { steps: 4 });
  await page.mouse.move(box.x + 60, at(1), { steps: 4 });
  await page.mouse.up();
  await expect(loop).toContainText(beatsLabel);
  await expect(page.getByTestId('playalong-loop-on')).toBeChecked();

  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => ribbonPasses(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  const rounds = await ribbonPasses(page);
  expect(rounds).toBeGreaterThanOrEqual(2);
  await expect(strip).toHaveAttribute('data-ribbons', entryPattern(String(rounds)));

  await strip.hover({ position: { x: 20, y: RIBBON_ROW_Y } });
  await expect(strip).toHaveAttribute(
    'title',
    new RegExp(`^Looped ${String(rounds)} times, ${String(rounds)} today`),
  );

  await expect
    .poll(
      async () => {
        const held = await loopedOnServer(page, pieceId);
        return Object.values(held)[0]?.[RIBBON_KEY]?.passes ?? 0;
      },
      { timeout: 15_000, message: 'waiting for the server to hold the ribbon' },
    )
    .toBe(rounds);

  await page.reload();
  await expect(canvas).toBeVisible();
  await expect.poll(() => ribbonPasses(page), { timeout: 15_000 }).toBe(rounds);

  const stripBox = await strip.boundingBox();
  if (!stripBox) throw new Error('no bar strip');
  const cell = Number(await strip.getAttribute('data-cell-width'));
  await page.mouse.move(stripBox.x + cell * 2.5, stripBox.y + 10);
  await page.mouse.down();
  await page.mouse.move(stripBox.x + cell * 3.5, stripBox.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect(loop).not.toContainText(beatsLabel);
  await strip.click({ position: { x: 20, y: RIBBON_ROW_Y } });
  await expect(loop).toContainText(beatsLabel);
  await expect(page.getByTestId('playalong-loop-on')).toBeChecked();

  page.once('dialog', (d) => void d.accept('Turn'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit-count')).toHaveText(
    strings.playAlong.ribbonCount(rounds),
  );
  expect(await ribbonPasses(page)).toBe(rounds);

  await page.getByTestId('playalong-ribbons').uncheck();
  await expect(strip).toHaveAttribute('data-ribbons', '');
  await expect(strip).not.toHaveAttribute('data-ribbons-hidden', /.*/);
  await expect(page.getByTestId('hard-bit-count')).toHaveCount(0);
  expect((await strip.boundingBox())?.height).toBe(30);
  await page.getByTestId('playalong-ribbons').check();
  await expect.poll(() => ribbonPasses(page)).toBe(rounds);
  expect((await strip.boundingBox())?.height).toBe(54);
});
