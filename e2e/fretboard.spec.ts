import {
  GUITAR_NECK_STUDY,
  makeMusicXml,
  PIANO_WALTZ,
  type FixtureScore,
} from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { createPiece, pressedKeys, settledBox } from './support/helpers.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const xmlFile = (score: FixtureScore) => ({
  name: `${score.title}.musicxml`,
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(score)),
});

const PART = GUITAR_NECK_STUDY.parts[0]?.name ?? '';
const WRITTEN_C = ['5:3 file C', '4:2 file E', '3:0 file G', '2:1 file C', '1:0 file E'];
const GUESSED_E = [
  '6:0 guess E',
  '5:2 guess B',
  '4:2 guess E',
  '3:1 guess G♯',
  '2:0 guess B',
  '1:0 guess E',
];

const neck = (page: Page) => page.getByTestId('fretboard-canvas');
const toggle = (page: Page) => page.getByTestId('playalong-fretboard');

async function dots(page: Page): Promise<{ at: string; fill: string }[]> {
  const lit = (await neck(page).getAttribute('data-lit')) ?? '';
  return lit
    .split(' ')
    .filter(Boolean)
    .map((dot) => {
      const [string = '', fret = '', from = '', name = '', fill = ''] = dot.split(':');
      return { at: `${string}:${fret} ${from} ${name}`, fill };
    });
}

const places = async (page: Page) => (await dots(page)).map((d) => d.at);

const next = (page: Page) => page.getByRole('button', { name: tips.playAlong.nextBar }).click();
const transposeUp = (page: Page) =>
  page.getByRole('button', { name: tips.playAlong.up, exact: true }).click();
const transposeDown = (page: Page) =>
  page.getByRole('button', { name: tips.playAlong.down, exact: true }).click();

async function boxOf(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} is not on screen`);
  return box;
}

const placeOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const scrolled = { x: 0, y: 0 };
    for (let up = el.parentElement; up; up = up.parentElement) {
      scrolled.x += up.scrollLeft;
      scrolled.y += up.scrollTop;
    }
    return { x: x + scrolled.x, y: y + scrolled.y, width, height };
  });

async function expectNeckInWindow(page: Page, windowHeight: number): Promise<void> {
  const box = await boxOf(page, '[data-testid="fretboard"]');
  expect(box.y).toBeGreaterThan(0);
  expect(box.y + box.height).toBeLessThanOrEqual(windowHeight + 0.5);
}

test('the fretboard lights each sounding note where the file says or where the app puts it, moves with the capo, and names what does not fit', async ({
  page,
}) => {
  await createPiece(page, 'Neck Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(xmlFile(GUITAR_NECK_STUDY));
  await expect(neck(page)).toBeVisible();
  await expect(toggle(page)).toBeChecked();
  await expect(page.locator('label', { has: toggle(page) })).toHaveAttribute(
    'title',
    tips.playAlong.fretboard,
  );

  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  const fills = new Set((await dots(page)).map((d) => d.fill));
  expect(fills).toEqual(new Set(Object.values(await pressedKeys(page))));
  const board = page.getByTestId('fretboard');
  const legend = page.getByTestId('fretboard-legend');
  await expect(legend).toContainText(strings.playAlong.neckGiven(5));
  await expect(legend).toContainText(strings.playAlong.neckGuessed(8));
  await expect(legend).toContainText(strings.playAlong.neckOff(2));
  await settledBox(page);
  await board.screenshot({ path: 'evidence/fretboard-from-the-file.png' });

  await next(page);
  await expect.poll(() => places(page)).toEqual(GUESSED_E);
  await expect(neck(page)).toHaveAttribute('data-off', '');
  await board.screenshot({ path: 'evidence/fretboard-guessed.png' });

  await next(page);
  await expect.poll(() => places(page)).toEqual(['1:0 guess E']);
  await expect(neck(page)).toHaveAttribute('data-off', '36:low 96:high');
  await board.screenshot({ path: 'evidence/fretboard-not-playable.png' });

  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await transposeUp(page);
  await transposeUp(page);
  await expect(page.getByTestId('playalong-capo')).toHaveText(strings.playAlong.capo(2));
  await expect(legend).toContainText(strings.playAlong.capo(2));
  await expect(neck(page)).toHaveAttribute('data-capo', '2');
  await expect
    .poll(() => places(page))
    .toEqual(['5:5 file D', '4:4 file F♯', '3:2 file A', '2:3 file D', '1:2 file F♯']);
  await board.screenshot({ path: 'evidence/fretboard-capo.png' });

  await transposeDown(page);
  await transposeDown(page);
  await expect(page.getByTestId('playalong-capo')).toHaveCount(0);
  await transposeDown(page);
  await expect(neck(page)).toHaveAttribute('data-capo', '0');
  await expect
    .poll(() => places(page))
    .toEqual(['6:7 guess B', '5:6 guess D♯', '4:4 guess F♯', '3:4 guess B', '2:4 guess D♯']);

  await page.getByTestId('playalong-compact').click();
  await expect(page.locator('.topbar')).toBeHidden();
  await settledBox(page);
  await expectNeckInWindow(page, 900);
});

test('the fretboard follows hide and mute like the keys, is remembered per piece, and stays away from a piano player', async ({
  page,
}) => {
  await createPiece(page, 'Neck Choices', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(xmlFile(GUITAR_NECK_STUDY));
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);

  await page.getByRole('button', { name: tips.playAlong.mute(PART), exact: true }).click();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  await page.getByRole('button', { name: tips.playAlong.hide(PART), exact: true }).click();
  await expect.poll(() => places(page)).toEqual([]);
  expect(await pressedKeys(page)).toEqual({});
  await page.getByRole('button', { name: tips.playAlong.show(PART), exact: true }).click();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);

  await toggle(page).uncheck();
  await expect(page.getByTestId('fretboard')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toHaveAttribute('data-pressed', /48:/);
  await expect(toggle(page)).not.toBeChecked();
  await expect(page.getByTestId('fretboard')).toHaveCount(0);
  await toggle(page).check();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);

  await createPiece(page, 'Piano Choices', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(xmlFile(PIANO_WALTZ));
  await expect(page.getByTestId('playalong-canvas')).toHaveAttribute('data-pressed', /71:/);
  await expect(toggle(page)).toHaveCount(0);
  await expect(page.getByTestId('fretboard')).toHaveCount(0);
  await page
    .getByTestId('playalong-play-on')
    .getByRole('button', { name: strings.playAlong.playOnModes.guitar })
    .click();
  await expect(neck(page)).toBeVisible();
  await expect.poll(async () => (await dots(page)).length).toBe(2);
});

test('while it plays the fretboard changes its notes and nothing on the screen moves, in Both, Notes and distraction-free at laptop size', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await createPiece(page, 'Neck Room');
  await page.getByTestId('upload-music').setInputFiles(xmlFile(GUITAR_NECK_STUDY));
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await expect(page.getByTestId('notation-svg')).toBeVisible({ timeout: 30_000 });
  await settledBox(page);
  const scoreBefore = await placeOf(page, '.score-frame');
  await toggle(page).uncheck();
  await expect(page.getByTestId('fretboard')).toHaveCount(0);
  expect(await placeOf(page, '.score-frame')).toEqual(scoreBefore);
  await toggle(page).check();
  await expect(neck(page)).toBeVisible();
  expect(await placeOf(page, '.score-frame')).toEqual(scoreBefore);

  await page.getByTestId('playalong-compact').click();
  await expect(page.locator('.topbar')).toBeHidden();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  await settledBox(page);

  const layout = async () => ({
    score: await boxOf(page, '.score-frame'),
    notes: await boxOf(page, '[data-testid="playalong-canvas"]'),
    neck: await boxOf(page, '[data-testid="fretboard"]'),
  });
  const before = await layout();
  expect(before.notes.height).toBeGreaterThanOrEqual(200);
  expect(before.neck.y).toBeGreaterThanOrEqual(before.notes.y + before.notes.height - 1);
  await expectNeckInWindow(page, 768);

  const play = page.getByTestId('playalong-play');
  await play.click();
  await expect.poll(() => places(page), { timeout: 20_000 }).toEqual(GUESSED_E);
  expect(await layout()).toEqual(before);
  await expect(neck(page)).toHaveAttribute('data-off', '36:low 96:high');
  expect(await layout()).toEqual(before);
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  await page.screenshot({ path: 'evidence/fretboard-both-laptop.png' });

  await page.getByTestId('dock-head').locator('[data-piece-view="notes"]').click();
  await expect(page.getByTestId('score-scroller')).toHaveCount(0);
  await expect
    .poll(async () => (await boxOf(page, '[data-testid="fretboard"]')).width)
    .toBeGreaterThan(before.neck.width + 200);
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);

  const compact = page.getByTestId('playalong-compact');
  const stave = () => boxOf(page, '[data-testid="notation-frame"]');
  const switchNeck = async (on: boolean) => {
    await compact.click();
    await toggle(page).setChecked(on);
    await compact.click();
    await expect(toggle(page)).toBeHidden();
    await expect(page.getByTestId('fretboard')).toHaveCount(on ? 1 : 0);
    await settledBox(page);
  };
  await switchNeck(false);
  const handle = await boxOf(page, '[data-testid="playalong-resize"]');
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, 760, { steps: 6 });
  await page.mouse.up();
  await settledBox(page);
  const tall = (await stave()).height;
  expect(tall).toBeGreaterThan(500);
  await switchNeck(true);
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  const fitted = async () => ({
    stave: await stave(),
    notes: await boxOf(page, '[data-testid="playalong-canvas"]'),
    neck: await boxOf(page, '[data-testid="fretboard"]'),
  });
  const still = await fitted();
  expect(still.stave.height).toBeLessThan(tall - 50);
  expect(still.stave.height).toBeGreaterThan(200);
  expect(still.notes.height).toBeGreaterThanOrEqual(159);
  await expectNeckInWindow(page, 768);
  await play.click();
  await expect.poll(() => places(page), { timeout: 20_000 }).toEqual(GUESSED_E);
  expect(await fitted()).toEqual(still);
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await page.getByTestId('playalong-resize').click();
  await switchNeck(false);
  expect((await stave()).height).toBe(tall);
  await switchNeck(true);
  await compact.click();
  await expect(toggle(page)).toBeVisible();
  await expect.poll(async () => (await stave()).height).toBe(tall);
  await compact.click();
  await expect(toggle(page)).toBeHidden();
  await page.getByTestId('playalong-resize').dblclick();
  await expect(page.getByTestId('notation-frame')).not.toHaveAttribute('style', /height/);

  await page.mouse.move(300, 600);
  await page.keyboard.press('\\');
  await expect
    .poll(async () => (await boxOf(page, '[data-testid="fretboard"]')).width)
    .toBeGreaterThan(1300);
  await expect(page.locator('.dock')).toBeHidden();
  await expect.poll(() => places(page)).toEqual(WRITTEN_C);
  await settledBox(page);
  await page.screenshot({ path: 'evidence/fretboard-distraction-free.png' });
});
