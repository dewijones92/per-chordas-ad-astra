import { readFileSync } from 'node:fs';
import {
  GUITAR_STYLE_WALTZ,
  makeMscx,
  makeMusicXml,
  PIANO_WALTZ,
  zipScore,
} from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import {
  CLICK_PITCHES,
  clickBar,
  clickTimes,
  sampleClock,
  watchCountIns,
  watchGapLogs,
  createPiece,
  eventuallyInRemote,
  openLibrary,
  remoteLog,
  watchVoices,
} from './support/helpers.ts';
import { strings, tips, units } from '../apps/web/src/strings.ts';
import { PERCENT_INPUT_SETTLE_MS } from '../apps/web/src/ui/percent-input-settle.ts';

const waltzMscz = () => ({
  name: 'Fixture Waltz.mscz',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(zipScore('waltz.mscx', makeMscx(PIANO_WALTZ, '4.50'))),
});

const waltzXml = () => ({
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
});

const position = async (page: Page) =>
  Number(await page.getByTestId('playalong-canvas').getAttribute('data-position'));

async function dragBars(page: Page, from: number, to: number): Promise<void> {
  const strip = page.getByTestId('playalong-bars');
  let box = await strip.boundingBox();
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150);
    const next = await strip.boundingBox();
    if (box && next?.y === box.y && next.x === box.x) break;
    box = next;
  }
  if (!box) throw new Error('no bar strip');
  const cell = Number(await strip.getAttribute('data-cell-width'));
  await page.mouse.move(box.x + cell * (from + 0.5), box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + cell * (to + 0.5), box.y + 10, { steps: 5 });
  await page.mouse.up();
}

test('a MuseScore file plays as falling notes, transposes, loops, and remembers it all', async ({
  page,
}) => {
  const id = await createPiece(page, 'Waltz Practice', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-part')).toHaveText([/Piano RH/, /Piano LH/]);
  await expect(page.getByTestId('playalong-key')).toContainText('G major');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(0.5);
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await expect(page.getByTestId('playalong-key')).toContainText('now A major');
  await expect(page.getByTestId('playalong-play-on').locator('[aria-pressed="true"]')).toHaveText(
    strings.playAlong.playOnModes.auto,
  );
  await expect(page.getByTestId('playalong-play-on-note')).toContainText(
    strings.playAlong.playOnModes.piano,
  );
  await expect(page.getByTestId('playalong-capo')).toHaveCount(0);
  await page
    .getByTestId('playalong-play-on')
    .getByRole('button', { name: strings.playAlong.playOnModes.guitar })
    .click();
  await expect(page.getByTestId('playalong-play-on-note')).toHaveCount(0);
  await expect(page.getByTestId('playalong-capo')).toContainText('Capo 2');
  const json = await eventuallyInRemote(`pieces/${id}/piece.json`, (t) =>
    t.includes('"transpose": 2'),
  );
  expect(JSON.parse(json)).toMatchObject({ music: [{ file: 'fixture-waltz.mscz', transpose: 2 }] });
  expect(remoteLog().join('\n')).toContain(
    "Transpose fixture-waltz.mscz to +2 in 'Waltz Practice'",
  );

  await dragBars(page, 0, 1);
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–2');

  await page.getByRole('button', { name: 'Hide Piano RH' }).click();
  await page.getByRole('button', { name: 'Mute Piano LH' }).click();
  await page.getByLabel('Play-along speed').fill('60');
  await expect(page.getByTestId('playalong-speed')).toHaveValue('60');
  await page.getByTestId('playalong-names').check();

  await page.reload();
  await expect(page.getByTestId('playalong-key')).toContainText('now A major');
  await expect(page.getByTestId('playalong-capo')).toContainText('Capo 2');
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–2');
  await expect(page.getByTestId('playalong-speed')).toHaveValue('60');
  await expect(page.getByRole('button', { name: 'Show Piano RH' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unmute Piano LH' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mute Piano RH' })).toBeVisible();
  await expect(page.getByTestId('playalong-names')).toBeChecked();
});

test('a loop switched off plays straight through, keeps its bars, and comes back on when set', async ({
  page,
}) => {
  await createPiece(page, 'Loop Switch', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const loopOn = page.getByTestId('playalong-loop-on');
  await expect(loopOn).toBeDisabled();
  await expect(loopOn).not.toBeChecked();
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(loopOn).toBeChecked();
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1);
  await page.waitForTimeout(1500);
  expect(await position(page)).toBeLessThan(1.55);

  await loopOn.uncheck();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1.7);
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-play').click();

  await page.reload();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(page.getByTestId('playalong-loop-on')).not.toBeChecked();
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop-on')).toBeChecked();
});

test('speed goes down to 5% in half-percent steps, takes a typed speed, and speeds up by a chosen step to a chosen stop', async ({
  page,
}) => {
  await createPiece(page, 'Fine Speed', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const speed = page.getByTestId('playalong-speed');
  await page.getByLabel('Play-along speed').fill('5');
  await expect(speed).toHaveValue('5');
  await expect(page.getByRole('button', { name: tips.playAlong.slower })).toBeDisabled();
  await page.getByRole('button', { name: tips.playAlong.faster }).click();
  await expect(speed).toHaveValue('5.5');
  await speed.fill('50');
  await speed.press('Enter');
  await expect(speed).toHaveValue('50');
  await speed.blur();
  await page.keyboard.press(']');
  await expect(speed).toHaveValue('50.5');
  await page.keyboard.press('[');
  await expect(speed).toHaveValue('50');

  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await page.getByTestId('playalong-ramp').check();
  await page.getByTestId('playalong-ramp-step').fill('5');
  await page.getByTestId('playalong-ramp-step').press('Enter');
  await page.getByTestId('playalong-ramp-target').fill('55');
  await page.getByTestId('playalong-ramp-target').press('Enter');
  await expect(page.getByTestId('playalong-ramp-next')).toHaveText('→ 52.5%');
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await speed.fill('5');
  await speed.fill('50');
  await page.waitForTimeout(PERCENT_INPUT_SETTLE_MS + 100);
  await expect(speed).toBeFocused();
  await expect(speed).toHaveValue('52.5', { timeout: 10_000 });
  await expect(speed).toBeFocused();
  await expect(speed).toHaveValue('55', { timeout: 10_000 });
  await expect(page.getByTestId('playalong-ramp-next')).toHaveCount(0);
  await expect(page.getByTestId('playalong-ramp-done')).toHaveText(strings.playAlong.rampDone(55));
  await expect(page.getByTestId('playalong-ramp-done')).toHaveAttribute(
    'title',
    tips.playAlong.rampDone,
  );
  await page.waitForTimeout(4000);
  await expect(speed).toHaveValue('55');
  await page.getByTestId('playalong-play').click();

  await page.reload();
  await expect(page.getByTestId('playalong-ramp-step')).toHaveValue('5');
  await expect(page.getByTestId('playalong-ramp-target')).toHaveValue('55');
});

test('speed up each loop can add fixed points instead of a share of the current speed, and remembers the choice', async ({
  page,
}) => {
  await createPiece(page, 'Fixed Ramp', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const speed = page.getByTestId('playalong-speed');
  await speed.fill('50');
  await speed.press('Enter');
  await expect(speed).toHaveValue('50');
  await speed.blur();

  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await page.getByTestId('playalong-ramp').check();
  const mode = page.getByTestId('playalong-ramp-mode');
  const share = mode.getByRole('button', { name: strings.playAlong.rampModes.relative });
  const points = mode.getByRole('button', { name: strings.playAlong.rampModes.fixed });
  await expect(share).toHaveAttribute('aria-pressed', 'true');
  await expect(points).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('playalong-ramp-step').fill('5');
  await page.getByTestId('playalong-ramp-step').press('Enter');
  await page.getByTestId('playalong-ramp-target').fill('52');
  await page.getByTestId('playalong-ramp-target').press('Enter');
  await expect(page.getByTestId('playalong-ramp-next')).toHaveText(units.nextPass(52));

  await points.click();
  await expect(points).toHaveAttribute('aria-pressed', 'true');
  await expect(share).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('playalong-ramp-step').fill('1');
  await page.getByTestId('playalong-ramp-step').press('Enter');
  await expect(page.getByTestId('playalong-ramp-next')).toHaveText(units.nextPass(51));

  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(speed).toHaveValue('51', { timeout: 10_000 });
  await expect(speed).toHaveValue('52', { timeout: 10_000 });
  await expect(page.getByTestId('playalong-ramp-next')).toHaveCount(0);
  await expect(page.getByTestId('playalong-ramp-done')).toHaveText(strings.playAlong.rampDone(52));
  await page.getByTestId('playalong-play').click();

  await page.reload();
  await expect(
    page
      .getByTestId('playalong-ramp-mode')
      .getByRole('button', { name: strings.playAlong.rampModes.fixed }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('playalong-ramp-step')).toHaveValue('1');
});

test('speed up each loop takes a step under half a percent as typed, and remembers it', async ({
  page,
}) => {
  const id = await createPiece(page, 'Fine Ramp', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const speed = page.getByTestId('playalong-speed');
  await speed.fill('46.5');
  await speed.press('Enter');
  await expect(speed).toHaveValue('46.5');
  await speed.blur();

  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await page.getByTestId('playalong-ramp').check();
  await page
    .getByTestId('playalong-ramp-mode')
    .getByRole('button', { name: strings.playAlong.rampModes.fixed })
    .click();
  const step = page.getByTestId('playalong-ramp-step');
  await step.fill('0.25');
  await step.press('Enter');
  await expect(step).toHaveValue('0.25');
  await page.getByTestId('playalong-ramp-target').fill('50');
  await page.getByTestId('playalong-ramp-target').press('Enter');
  await expect(page.getByTestId('playalong-ramp-next')).toHaveText(units.nextPass(46.75));

  await expect
    .poll(async () => (await heldPlayAlong(page, id))?.rampStep, {
      timeout: 15_000,
      message: 'waiting for the server to hold the fine ramp step',
    })
    .toBe(0.0025);

  await page.reload();
  await expect(page.getByTestId('playalong-ramp-step')).toHaveValue('0.25');
});

test('a speed-up step typed while playing counts at once, with no Enter and without leaving the box', async ({
  page,
}) => {
  await createPiece(page, 'Typed Ramp', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  const speed = page.getByTestId('playalong-speed');
  await speed.fill('50');
  await speed.press('Enter');
  await expect(speed).toHaveValue('50');
  await speed.blur();

  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await page.getByTestId('playalong-ramp').check();
  await page
    .getByTestId('playalong-ramp-mode')
    .getByRole('button', { name: strings.playAlong.rampModes.fixed })
    .click();
  const step = page.getByTestId('playalong-ramp-step');
  await step.fill('1');
  await step.press('Enter');
  await page.getByTestId('playalong-ramp-target').fill('99');
  await page.getByTestId('playalong-ramp-target').press('Enter');
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(speed).toHaveValue('51', { timeout: 10_000 });

  await step.fill('0.5');
  await expect(step).toBeFocused();
  const now = Number(await speed.inputValue());
  await expect(page.getByTestId('playalong-ramp-next')).toHaveText(units.nextPass(now + 0.5));
  await expect
    .poll(async () => Number(await speed.inputValue()) % 1, { timeout: 15_000 })
    .toBe(0.5);
  await expect(step).toBeFocused();
  await page.getByTestId('playalong-play').click();
});

test('speed up each loop plays the looped bar faster every time round, and a hard bit keeps its best', async ({
  page,
}) => {
  const id = await createPiece(page, 'Ramp Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(page.getByTestId('hard-bit')).toContainText('Opening');
  await page.getByTestId('playalong-ramp').check();
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-speed')).toHaveValue('52.5', { timeout: 10_000 });
  await expect(page.getByTestId('playalong-speed')).toHaveValue('55.1', { timeout: 10_000 });
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('hard-bit-best')).toHaveText(/best (50|52\.5)%/);
  const json = await eventuallyInRemote(`pieces/${id}/hard-bits.json`, (t) =>
    t.includes('"bestSpeed": 0.525'),
  );
  expect(JSON.parse(json)).toMatchObject({
    files: { 'fixture-waltz.mscz': [{ name: 'Opening', fromBar: 1, toBar: 1 }] },
  });
  expect(remoteLog('%B').join('\n')).toContain("Mark hard bit 'Opening' in 'Ramp Study'");

  await page.getByRole('button', { name: 'Clear the loop' }).click();
  await page.reload();
  await page.getByTestId('hard-bit').getByRole('button', { name: 'Opening', exact: true }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
});

test('a hard bit keeps a best speed for the hand you play, and its chip says which', async ({
  page,
}) => {
  const id = await createPiece(page, 'Hand Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(page.getByTestId('hard-bit-best')).toHaveText(strings.playAlong.best(0));

  await page
    .getByTestId('playalong-i-play')
    .getByRole('button', { name: strings.playAlong.iPlayModes.right })
    .click();
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('hard-bit-best')).toHaveText(
    strings.playAlong.bestHands(units.bestRight(50)),
    { timeout: 10_000 },
  );
  await page.getByTestId('playalong-play').click();

  const json = await eventuallyInRemote(`pieces/${id}/hard-bits.json`, (t) =>
    t.includes('"bestHand"'),
  );
  expect(JSON.parse(json)).toMatchObject({
    files: { 'fixture-waltz.mscz': [{ name: 'Opening', bestSpeed: 0, bestHand: { right: 0.5 } }] },
  });
  expect(remoteLog('%B').join('\n')).toContain(
    "Hard bit 'Opening' right hand up to 50% in 'Hand Study'",
  );
});

test('a new piece can start from a MuseScore file, named from it, and opens in Play-along', async ({
  page,
}) => {
  await openLibrary(page);
  await page.getByTestId('new-piece').click();
  const dialog = page.getByTestId('new-piece-dialog');
  await dialog.locator('input[name="music"]').setInputFiles(waltzMscz());
  await expect(dialog.locator('input[name="title"]')).toHaveValue('Fixture Waltz');
  await expect(dialog.locator('input[name="artist"]')).toHaveValue('Fixture Composer');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/piece\/fixture-waltz$/);
  await expect(page.getByTestId('piece-title')).toHaveText('Fixture Waltz');
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-key')).toContainText('G major');
  await eventuallyInRemote('pieces/fixture-waltz/piece.json', (t) =>
    t.includes('"file": "fixture-waltz.mscz"'),
  );

  await openLibrary(page);
  await page.getByTestId('new-piece').click();
  await dialog.locator('input[name="title"]').fill('My Own Name');
  await dialog.locator('input[name="music"]').setInputFiles(waltzXml());
  await expect(dialog.locator('input[name="artist"]')).toHaveValue('Fixture Composer');
  await expect(dialog.locator('input[name="title"]')).toHaveValue('My Own Name');
});

test('hard bits that failed to load cannot be overwritten by saving a new one', async ({
  page,
}) => {
  const id = await createPiece(page, 'Hard Bit Guard', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await eventuallyInRemote(`pieces/${id}/hard-bits.json`, (t) => t.includes('Opening'));

  let failing = true;
  await page.route('**/api/pieces/*/hard-bits', (route) =>
    failing ? route.fulfill({ status: 502, body: 'bad gateway' }) : route.fallback(),
  );
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('hard-bits-error')).toBeVisible();
  await dragBars(page, 0, 1);
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–2');
  await expect(page.getByTestId('save-hard-bit')).toHaveCount(0);

  failing = false;
  await page
    .getByTestId('hard-bits-error')
    .getByRole('button', { name: strings.common.retry })
    .click();
  await expect(page.getByTestId('hard-bit')).toContainText('Opening');
  await expect(page.getByTestId('save-hard-bit')).toBeVisible();
});

test('the notation zooms with its buttons and Ctrl+wheel, and keeps the zoom after a reload', async ({
  page,
}) => {
  await createPiece(page, 'Zoom Etude', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  const notation = page.getByTestId('notation');
  await expect(notation).toHaveAttribute('data-scale', '38');
  const drawn = page.getByTestId('notation-svg').locator('svg').first();
  await expect(drawn).toBeVisible();
  const before = await drawn.boundingBox();
  if (!before) throw new Error('no drawn stave');
  const level = page.getByTestId('notation-zoom-level');
  await level.locator('..').getByRole('button', { name: 'Zoom in' }).click();
  await level.locator('..').getByRole('button', { name: 'Zoom in' }).click();
  await expect(level).toHaveText('120%');
  await expect(notation).toHaveAttribute('data-scale', '46');
  await expect
    .poll(async () => (await drawn.boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width * 1.15);
  const after = await drawn.boundingBox();
  expect(after?.height ?? 0).toBeGreaterThan(before.height * 1.15);
  const box = await notation.boundingBox();
  if (!box) throw new Error('no notation box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect(level).not.toHaveText('120%');
  const zoomed = await level.textContent();
  await page.reload();
  await expect(page.getByTestId('notation-zoom-level')).toHaveText(zoomed ?? '');
});

test('drawing on the notation is saved per bar, follows a transposition, and undoes on its own', async ({
  page,
}) => {
  const id = await createPiece(page, 'Notation Marks');
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.locator('[data-piece-view="split"]')).toHaveAttribute('aria-pressed', 'true');
  const pdfLayer = page.getByTestId('annotation-layer-1');
  await expect(pdfLayer).toBeVisible();
  await page.locator('.score-area [data-tool="stamp"]').click();
  await pdfLayer.click({ position: { x: 60, y: 60 } });
  await expect(pdfLayer).toHaveAttribute('data-items', '1');

  await page.getByTestId('notation-draw').click();
  await expect(page.getByTestId('zoom-level').last()).toHaveText('150%');
  const bar2 = page.getByTestId('notation-layer-2');
  await expect(bar2).toBeVisible();
  const b = await bar2.boundingBox();
  if (!b) throw new Error('no bar box');
  await page.keyboard.press('p');
  await page.mouse.move(b.x + 6, b.y + b.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 6, b.y + b.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await expect(bar2).toHaveAttribute('data-items', '1');
  const doc = JSON.parse(
    await eventuallyInRemote(`pieces/${id}/annotations/fixture-waltz.mscz.json`, (t) =>
      t.includes('"stroke"'),
    ),
  ) as { pages: Record<string, { kind: string }[]> };
  expect(Object.keys(doc.pages)).toEqual(['2']);
  expect(remoteLog('%s').join('\n')).toContain('fixture-waltz.mscz bar 2');

  await page.getByTestId('notation-draw-done').click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await expect(page.getByTestId('playalong-key')).toContainText('A♭ major');
  const measure2 = page.getByTestId('notation-svg').locator('g.measure').nth(1);
  await expect(async () => {
    const m = await measure2.boundingBox();
    const l = await bar2.boundingBox();
    expect(Math.abs((m?.x ?? 0) - (l?.x ?? 99))).toBeLessThan(1.5);
  }).toPass();
  await page.reload();
  await expect(page.getByTestId('notation-layer-2')).toHaveAttribute('data-items', '1');
  await page.locator('.score-area [data-tool="stamp"]').click();
  await page.getByTestId('annotation-layer-1').click({ position: { x: 90, y: 90 } });
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '2');

  await page.getByTestId('notation-draw').click();
  await page.locator('.playalong [data-tool="stamp"]').click();
  await page.getByTestId('notation-layer-2').click({ position: { x: 20, y: 30 } });
  await expect(page.getByTestId('notation-layer-2')).toHaveAttribute('data-items', '2');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('notation-layer-2')).toHaveAttribute('data-items', '1');
  await expect(page.getByTestId('annotation-layer-1')).toHaveAttribute('data-items', '2');
});

test('notation marks keep their text when clicked, and a mark on bar 1 stays on its note across a key change', async ({
  page,
}) => {
  const id = await createPiece(page, 'Bar One Marks', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await page.getByTestId('notation-draw').click();
  const bar1 = page.getByTestId('notation-layer-1');
  await expect(bar1).toBeVisible();
  const firstNote = page
    .getByTestId('notation-svg')
    .locator('g.measure')
    .first()
    .locator('g.note')
    .first();
  const noteX = async () => {
    const b = await firstNote.boundingBox();
    if (!b) throw new Error('no note');
    return b.x + b.width / 2;
  };
  const stampX = async () => {
    const b = await bar1.locator('text').first().boundingBox();
    if (!b) throw new Error('no stamp');
    return b.x + b.width / 2;
  };
  const before = await noteX();
  const layer = await bar1.boundingBox();
  if (!layer) throw new Error('no layer');
  await page.locator('.playalong [data-tool="stamp"]').click();
  await bar1.click({ position: { x: before - layer.x, y: layer.height * 0.3 } });
  await expect(bar1).toHaveAttribute('data-items', '1');
  const offset = (await stampX()) - before;

  await page.locator('.playalong [data-tool="text"]').click();
  const bar2 = page.getByTestId('notation-layer-2');
  const bar2Box = await bar2.boundingBox();
  if (!bar2Box) throw new Error('no bar 2');
  await bar2.click({ position: { x: 10, y: bar2Box.height * 0.8 } });
  const editor = page.getByTestId('text-editor');
  await editor.fill('hello');
  await editor.click({ position: { x: 5, y: 5 } });
  await expect(editor).toHaveValue('hello');
  await page.keyboard.press('Control+Enter');
  await eventuallyInRemote(`pieces/${id}/annotations/fixture-waltz.mscz.json`, (t) =>
    t.includes('hello'),
  );

  await page.getByTestId('notation-draw-done').click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await expect(page.getByTestId('playalong-key')).toContainText('A♭ major');
  await expect(async () => {
    expect(Math.abs((await stampX()) - (await noteX()) - offset)).toBeLessThan(3);
  }).toPass();
});

test('the score and the falling notes show side by side, or one at a time', async ({ page }) => {
  await createPiece(page, 'Split View Etude');
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.locator('.page canvas').first()).toBeVisible();
  await expect(page.locator('[data-piece-view="split"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('[data-piece-view="score"]').click();
  await expect(page.getByTestId('playalong-canvas')).toHaveCount(0);
  await expect(page.locator('.page canvas').first()).toBeVisible();

  await page.locator('[data-piece-view="notes"]').click();
  await expect(page.locator('.page')).toHaveCount(0);
  await page.getByTestId('playalong-canvas').click();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('k');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');

  await openLibrary(page);
  await page
    .getByTestId('piece-card')
    .filter({ hasText: 'Split View Etude' })
    .getByRole('link')
    .click();
  await expect(page.locator('[data-piece-view="notes"]')).toHaveAttribute('aria-pressed', 'true');
});

test('the notation shows above the falling notes, follows playback and transposes', async ({
  page,
}) => {
  await createPiece(page, 'Notation Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  const svg = page.getByTestId('notation-svg');
  await expect(svg).toBeVisible({ timeout: 20_000 });
  await expect(svg.locator('g.measure')).toHaveCount(3);
  await expect(svg.locator('g.keySig g.keyAccid')).toHaveCount(2);

  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(0.3);
  await expect.poll(() => svg.locator('.pa-playing').count(), { timeout: 8000 }).toBeGreaterThan(0);
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');

  await svg.locator('g.measure').nth(2).locator('g.note').first().click();
  await expect.poll(() => position(page)).toBeCloseTo(4.5, 1);

  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await expect(page.getByTestId('playalong-key')).toContainText('now A major');
  await expect(svg.locator('g.keySig g.keyAccid')).toHaveCount(6, { timeout: 20_000 });

  await page.getByTestId('playalong-notation').uncheck();
  await expect(page.getByTestId('notation')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-notation')).not.toBeChecked();
  await expect(page.getByTestId('notation')).toHaveCount(0);
});

test('a count-in bar plays before the music starts, and the click is remembered', async ({
  page,
}) => {
  await createPiece(page, 'Count In Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-countin')).toBeChecked();
  await page.getByTestId('playalong-click').check();
  const countIns = watchCountIns(page);
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  const samples = await sampleClock(page, (s) => (s.at(-1)?.position ?? 0) > 0.3);
  await page.getByTestId('playalong-play').click();
  const count = countIns[0];
  if (!count) throw new Error('no count-in logged');
  expect(count.beats).toBe(3);
  const end = count.at + count.beats * count.seconds;
  const during = samples.filter((x) => x.clock > count.at && x.clock < end - 0.05);
  expect(during.length).toBeGreaterThan(3);
  expect(Math.max(...during.map((x) => x.position))).toBeLessThan(0.05);
  expect(samples.at(-1)?.position).toBeGreaterThan(0.3);

  await page.getByTestId('playalong-countin').uncheck();
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-countin')).not.toBeChecked();
  await expect(page.getByTestId('playalong-click')).toBeChecked();
});

test('the count-in can be a number of beats, plays again each time a loop goes round, and is remembered', async ({
  page,
}) => {
  await createPiece(page, 'Loop Count In', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await expect(page.getByTestId('playalong-countin')).toBeChecked();
  await page.getByTestId('playalong-countin-length').selectOption('2');
  const countIns = watchCountIns(page);
  await page.getByTestId('playalong-play').click();
  const samples = await sampleClock(page, () => countIns.length >= 3);
  await page.getByTestId('playalong-play').click();
  expect(countIns.length).toBeGreaterThanOrEqual(2);
  for (const count of countIns.slice(0, 2)) expect(count.beats).toBe(2);
  const wrap = countIns[1];
  if (!wrap) throw new Error('no count-in at the wrap');
  const held = samples.filter(
    (x) => x.clock > wrap.at + 0.05 && x.clock < wrap.at + wrap.beats * wrap.seconds - 0.05,
  );
  expect(held.length).toBeGreaterThan(3);
  expect(Math.max(...held.map((x) => x.position))).toBeLessThan(0.05);
  expect(samples.some((x) => x.position > 1.2)).toBe(true);

  await page.getByTestId('playalong-countin').uncheck();
  await expect(page.getByTestId('playalong-countin-length')).toBeDisabled();
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-countin-length')).toHaveValue('2');
  await expect(page.getByTestId('playalong-countin-length')).toBeDisabled();
});

test('speed up each loop with a count-in waits for the count-in before every pass, and the speed box keeps up', async ({
  page,
}) => {
  await createPiece(page, 'Ramp Count In', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByLabel('Play-along speed').press('Enter');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-countin')).toBeChecked();
  await page.getByTestId('playalong-countin-length').selectOption('1');
  await page.getByTestId('playalong-ramp').check();
  const countIns = watchCountIns(page);
  await page.getByTestId('playalong-play').click();
  const samples = await sampleClock(page, () => countIns.length >= 4, 30_000);
  await expect(page.getByTestId('playalong-speed')).toHaveValue('57.9');
  await page.getByTestId('playalong-play').click();
  expect(countIns.length).toBeGreaterThanOrEqual(4);
  for (const wrap of countIns.slice(1, 3)) {
    const held = samples.filter(
      (x) => x.clock > wrap.at + 0.05 && x.clock < wrap.at + wrap.beats * wrap.seconds - 0.05,
    );
    expect(held.length).toBeGreaterThan(3);
    expect(Math.max(...held.map((x) => x.position))).toBeLessThan(0.05);
  }
});

test('per beat: Auto clicks on the beat at full speed and fills in at half speed; ♫ adds a softer click between the beats, and is remembered', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const started: number[] = [];
    (window as unknown as { clickPitches: number[] }).clickPitches = started;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number) {
      started.push(Math.round(this.frequency.value));
      start.call(this, when);
    };
  });
  const pitches = () =>
    page.evaluate(() => (window as unknown as { clickPitches: number[] }).clickPitches.slice());
  await createPiece(page, 'Half Beat Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-per-beat')).toHaveCount(0);
  await page.getByTestId('playalong-countin').uncheck();
  await page.getByTestId('playalong-click').check();
  await expect(page.getByTestId('playalong-per-beat')).toHaveAttribute('data-value', 'auto');

  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1.2);
  await page.getByTestId('playalong-play').click();
  const plain = await pitches();
  expect(plain.filter((p) => p === 1175).length).toBeGreaterThan(0);
  expect(plain.filter((p) => p === 784)).toHaveLength(0);

  await page.getByTestId('playalong-speed').fill('50');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect(page.getByTestId('playalong-canvas')).toHaveAttribute('data-position', '0.000');
  const before = (await pitches()).length;
  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1.2);
  await page.getByTestId('playalong-play').click();
  const slow = (await pitches()).slice(before);
  const slowBeats = slow.filter((p) => p === 1175 || p === 1760).length;
  const slowSubs = slow.filter((p) => p === 784).length;
  expect(slowSubs).toBeGreaterThan(0);
  expect(Math.abs(slowSubs - slowBeats)).toBeLessThanOrEqual(2);
  await page.getByTestId('playalong-speed').fill('100');
  await page.keyboard.press('Enter');

  await page
    .getByTestId('playalong-per-beat')
    .getByRole('button', { name: tips.metronome.eighth })
    .click();
  await expect(page.getByTestId('playalong-per-beat')).toHaveAttribute('data-value', '2');
  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect(page.getByTestId('playalong-canvas')).toHaveAttribute('data-position', '0.000');
  const fast = (await pitches()).length;
  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1.5);
  await page.getByTestId('playalong-play').click();
  const halves = (await pitches()).slice(fast);
  const beats = halves.filter((p) => p === 1175 || p === 1760).length;
  const subs = halves.filter((p) => p === 784).length;
  expect(subs).toBeGreaterThan(0);
  expect(Math.abs(subs - beats)).toBeLessThanOrEqual(2);

  await page.reload();
  await expect(page.getByTestId('playalong-per-beat')).toHaveAttribute('data-value', '2');
});

test('drums play the beat instead of the click, count the bar in with side sticks, and are remembered', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  await createPiece(page, 'Drum Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-drums')).not.toBeChecked();
  await expect(page.getByTestId('playalong-per-beat')).toHaveCount(0);
  await expect(page.getByTestId('playalong-groove')).toHaveCount(0);
  await page.getByTestId('playalong-drums').check();
  await expect(page.getByTestId('playalong-click')).not.toBeChecked();
  await expect(page.getByTestId('playalong-per-beat')).toBeVisible();
  await expect(page.getByTestId('playalong-groove')).toHaveText(strings.metronome.grooves.waltz);

  await expect(page.getByTestId('playalong-countin')).toBeChecked();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(900);
  expect(await position(page)).toBeLessThan(0.05);
  const sticks = (await voices()).filter((v) => v.type === 'square');
  expect(sticks).toHaveLength(3);
  await page.getByTestId('playalong-play').click();

  await page.getByTestId('playalong-countin').uncheck();
  const before = (await voices()).length;
  await page.getByTestId('playalong-play').click();
  await expect.poll(() => position(page), { timeout: 8000 }).toBeGreaterThan(1.8);
  await page.getByTestId('playalong-play').click();
  const heard = (await voices()).slice(before);
  expect(heard.filter((v) => v.type === 'square')).toHaveLength(0);
  expect(heard.filter((v) => v.type === 'sine').length).toBeGreaterThanOrEqual(2);
  expect(heard.filter((v) => v.type === 'triangle' && CLICK_PITCHES.includes(v.hz))).toHaveLength(
    0,
  );

  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-drums')).toBeChecked();
  await expect(page.getByTestId('playalong-click')).not.toBeChecked();
  await expect(page.getByTestId('playalong-per-beat')).toBeVisible();
});

test('the gap click is silent for the bars you choose, counts from the loop start, and is remembered', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  const logs = watchGapLogs(page);
  await createPiece(page, 'Gap Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  const gap = page.getByTestId('playalong-gap');
  const gapPlay = page.getByTestId('playalong-gap-play');
  const gapMute = page.getByTestId('playalong-gap-mute');

  await expect(gap).toHaveCount(0);
  await page.getByTestId('playalong-click').check();
  await expect(gap).not.toBeChecked();
  await expect(gapPlay).toHaveCount(0);
  await gap.check();
  await expect(gapPlay).toHaveValue('2');
  await expect(gapMute).toHaveValue('2');
  await gapPlay.fill('1');
  await gapMute.fill('1');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => clickTimes(await voices()).length, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(4);
  await page.getByTestId('playalong-play').click();
  const times = clickTimes(await voices());
  const [first = 0, second = 0, third = 0, fourth = 0] = times;
  const beat = (third - first) / 2;
  expect(beat).toBeGreaterThan(0.1);
  expect(second - first).toBeGreaterThanOrEqual(beat - 0.01);
  expect(second - first, `click 2 of ${JSON.stringify(times)}`).toBeLessThan(beat + 0.1);
  expect(fourth - third).toBeCloseTo(4 * beat, 1);
  await expect
    .poll(() => logs.slice(0, 2), { timeout: 5_000 })
    .toEqual([
      { state: 'silent', bar: 2 },
      { state: 'sounding', bar: 3 },
    ]);

  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  await expect(page.getByTestId('playalong-canvas')).toHaveAttribute('data-position', '0.000');
  await dragBars(page, 1, 2);
  const strip = page.getByTestId('playalong-bars');
  const cell = Number(await strip.getAttribute('data-cell-width'));
  await expect.poll(() => position(page), { timeout: 5_000 }).toBeGreaterThan(0.5);
  const loopStart = await position(page);
  await strip.click({ position: { x: cell * 2.5, y: 10 } });
  await expect.poll(() => position(page), { timeout: 5_000 }).toBeGreaterThan(loopStart + 0.5);
  const before = logs.length;
  await page.getByTestId('playalong-play').click();
  await expect
    .poll(() => logs.slice(before, before + 2), { timeout: 15_000 })
    .toEqual([
      { state: 'silent', bar: 3 },
      { state: 'sounding', bar: 2 },
    ]);
  await page.getByTestId('playalong-play').click();

  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(gap).toBeChecked();
  await expect(gapPlay).toHaveValue('1');
  await expect(gapMute).toHaveValue('1');
  await page.getByTestId('playalong-click').uncheck();
  await expect(gap).toHaveCount(0);
});

test('pausing while the piano is still loading stops it from starting', async ({ page }) => {
  await createPiece(page, 'Quick Pause', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-play').click();
  await page.getByTestId('playalong-play').click();
  await page.waitForTimeout(2500);
  expect(await position(page)).toBeLessThan(0.05);
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
});

test('a minute of play-along is logged to the practice log when you leave the piece', async ({
  page,
}) => {
  const past = new Date(Date.now() - 10 * 60_000);
  await page.clock.install({ time: past });
  const id = await createPiece(page, 'Logged Waltz', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await page.clock.fastForward('01:05');
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await page
    .locator('.nav')
    .getByRole('link', { name: strings.common.practiceLog, exact: true })
    .click();
  const month = past.toISOString().slice(0, 7).replace('-', '/');
  const log = await eventuallyInRemote(`log/${month}.jsonl`, (t) =>
    t.includes(`"pieceId":"${id}"`),
  );
  expect(log).toContain('Play-along: Fixture Waltz, up to 100% speed');
  await expect(page.getByTestId('session-list')).toContainText('Play-along: Fixture Waltz');
});

test('the piece exports as MusicXML and MIDI in the key it is transposed to', async ({ page }) => {
  await createPiece(page, 'Export Practice', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-key')).toContainText('G major');
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await expect(page.getByTestId('playalong-key')).toContainText('A major');

  const exportButton = (name: string) =>
    page.getByTestId('playalong-export').getByRole('button', { name });
  const [xmlFile] = await Promise.all([
    page.waitForEvent('download'),
    exportButton('💾 MusicXML').click(),
  ]);
  expect(xmlFile.suggestedFilename()).toBe('Fixture Waltz (+2).musicxml');
  const xml = readFileSync(await xmlFile.path(), 'utf8');
  expect(xml).toMatch(/^<\?xml/);
  expect(xml).toContain('<fifths>3</fifths>');

  const [midiFile] = await Promise.all([
    page.waitForEvent('download'),
    exportButton('💾 MIDI').click(),
  ]);
  expect(midiFile.suggestedFilename()).toBe('Fixture Waltz (+2).mid');
  expect(
    readFileSync(await midiFile.path())
      .subarray(0, 4)
      .toString('latin1'),
  ).toBe('MThd');
});

test('a file that is not music says why', async ({ page }) => {
  await createPiece(page, 'Broken Music', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'broken.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from('<html><body>not a score</body></html>'),
  });
  await expect(page.getByTestId('playalong-error')).toContainText(
    'Not a MuseScore or MusicXML file',
  );
});

test('by hand splits a guitar-style score so the hands never cross, thins its octaves, and lets one hand be hidden', async ({
  page,
}) => {
  const pressed = async () =>
    Object.fromEntries(
      ((await page.getByTestId('playalong-canvas').getAttribute('data-pressed')) ?? '')
        .split(' ')
        .filter(Boolean)
        .map((pair) => pair.split(':')),
    ) as Record<string, string>;
  const choice = page.getByTestId('playalong-by-hand');
  await createPiece(page, 'Hands Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Guitar Style.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('guitar.mscx', makeMscx(GUITAR_STYLE_WALTZ, '4.50'))),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(choice.locator('[aria-pressed="true"]')).toHaveText(
    strings.playAlong.handModes.auto,
  );
  await expect(page.getByTestId('playalong-by-hand-note')).toHaveText(
    strings.playAlong.autoChose(strings.playAlong.handModes.hands, units.autoWhy.noPianoStaves),
  );
  await expect(
    choice.getByRole('button', { name: strings.playAlong.handModes.parts }),
  ).toHaveAttribute('title', tips.playAlong.handModes.parts);
  await expect(page.getByTestId('playalong-by-hand-help-text')).toHaveCount(0);
  await page.getByTestId('playalong-by-hand-help').click();
  await expect(page.getByTestId('playalong-by-hand-help-text')).toContainText(
    strings.playAlong.handsHelp[0],
  );
  await page.getByTestId('playalong-by-hand-help').click();
  await expect(page.getByTestId('playalong-by-hand-help-text')).toHaveCount(0);
  await expect(page.getByTestId('playalong-part')).toHaveText([
    new RegExp(strings.playAlong.handNames.right),
    new RegExp(strings.playAlong.handNames.left),
  ]);
  const left = '#13b9a6';
  const right = '#6d3df2';
  await expect(page.getByTestId('playalong-thin-octaves')).toBeChecked();
  await expect(page.getByTestId('playalong-thin-octaves').locator('..')).toHaveAttribute(
    'title',
    tips.playAlong.thinOctaves,
  );
  await expect.poll(pressed).toEqual({ '48': left, '67': right });
  await page.getByTestId('playalong-thin-octaves').uncheck();
  await expect.poll(pressed).toEqual({ '48': left, '55': left, '67': right });
  const bassClefs = () =>
    page
      .getByTestId('notation-svg')
      .evaluate(
        (svg) =>
          [...svg.querySelectorAll('g.clef use')].filter((u) =>
            (u.getAttribute('xlink:href') ?? u.getAttribute('href') ?? '').includes('E062'),
          ).length,
      );
  await expect.poll(bassClefs).toBeGreaterThan(0);

  await choice.getByRole('button', { name: strings.playAlong.handModes.parts }).click();
  await expect(page.getByTestId('playalong-by-hand-note')).toHaveCount(0);
  await expect(page.getByTestId('playalong-thin-octaves')).toHaveCount(0);
  await expect.poll(bassClefs).toBe(0);
  await expect(page.getByTestId('playalong-part')).toHaveCount(2);
  await expect
    .poll(async () => {
      const p = await pressed();
      return p['55'] === p['67'] && p['48'] !== p['55'];
    })
    .toBe(true);

  await choice.getByRole('button', { name: strings.playAlong.handModes.hands }).click();
  await page.getByRole('button', { name: `Hide ${tips.playAlong.handNames.left}` }).click();
  await expect.poll(pressed).toEqual({ '67': right });

  await page.reload();
  await expect(choice.locator('[aria-pressed="true"]')).toHaveText(
    strings.playAlong.handModes.hands,
  );
  await expect(
    page.getByRole('button', { name: `Show ${tips.playAlong.handNames.left}` }),
  ).toBeVisible();
  await expect(page.getByTestId('playalong-thin-octaves')).not.toBeChecked();
});

test('stepping bars while paused moves the bar readout with the notes', async ({ page }) => {
  await createPiece(page, 'Paused Steps', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('playalong-position')).toContainText('Bar 1 ');
  await page.keyboard.press('.');
  await expect.poll(() => position(page)).toBeGreaterThan(1);
  await expect(page.getByTestId('playalong-position')).toContainText('Bar 2 ');
  await page.keyboard.press(',');
  await expect(page.getByTestId('playalong-position')).toContainText('Bar 1 ');
});

test('ringing tails let go of the keys after the strike while the notes still ring, and are remembered', async ({
  page,
}) => {
  const pressed = async () =>
    ((await page.getByTestId('playalong-canvas').getAttribute('data-pressed')) ?? '')
      .split(' ')
      .filter(Boolean)
      .map((pair) => pair.split(':')[0])
      .sort();
  await createPiece(page, 'Tails Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Guitar Style.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('guitar.mscx', makeMscx(GUITAR_STYLE_WALTZ, '4.50'))),
  });
  const canvas = page.getByTestId('playalong-canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(pressed).toEqual(['48', '67']);
  await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  await canvas.hover();
  const settled = async (): Promise<number> => {
    let last = await position(page);
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(150);
      const now = await position(page);
      if (now === last) return now;
      last = now;
    }
    return last;
  };
  for (let i = 0; i < 40 && (await settled()) < 0.28; i++) await page.mouse.wheel(0, -8);
  for (let i = 0; i < 40 && (await settled()) > 0.42; i++) await page.mouse.wheel(0, 3);
  expect(await position(page)).toBeGreaterThan(0.25);
  expect(await position(page)).toBeLessThan(0.45);
  await expect.poll(pressed).toEqual(['48', '67']);
  await page.getByTestId('playalong-tails').check();
  await expect.poll(pressed).toEqual([]);
  await page.reload();
  await expect(page.getByTestId('playalong-tails')).toBeChecked();
});

test('grow the loop starts with one bar of the loop you set and adds one after every pass until the whole loop plays', async ({
  page,
}) => {
  await createPiece(page, 'Grow Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  await dragBars(page, 0, 2);
  await expect(page.getByTestId('playalong-loop')).toContainText('📍');

  const grow = page.getByTestId('playalong-grow');
  await expect(grow).not.toBeChecked();
  await expect(page.getByTestId('playalong-grow-by')).toHaveCount(0);
  await expect(page.getByTestId('playalong-grow-dir')).toHaveCount(0);
  await expect(page.getByTestId('playalong-grow-now')).toHaveCount(0);

  await grow.check();
  await expect(page.getByTestId('playalong-grow-by')).toBeVisible();
  await expect(page.getByTestId('playalong-grow-dir')).toBeVisible();
  const now = page.getByTestId('playalong-grow-now');
  await expect(now).toHaveAttribute('data-bars', '1');
  await expect(now).toHaveAttribute('data-whole', 'false');
  await expect(now).toHaveText(strings.playAlong.growNow(1, 3, units.growBars(3)));
  await page.getByTestId('playalong-bars').screenshot({
    path: 'evidence/grow-strip-first-bar.png',
  });
  await page.screenshot({ path: 'evidence/grow-ticked-page.png' });

  await page.getByTestId('playalong-play').click();
  await expect(now).toHaveAttribute('data-bars', '2', { timeout: 10_000 });
  await expect(now).toHaveAttribute('data-whole', 'false');
  await expect(now).toHaveText(strings.playAlong.growNow(2, 3, units.growBars(3)));
  await expect(now).toHaveAttribute('data-bars', '3', { timeout: 10_000 });
  await expect(now).toHaveAttribute('data-whole', 'true');
  await expect(now).toHaveText(strings.playAlong.growWhole);
  await page.getByTestId('playalong-bars').screenshot({
    path: 'evidence/grow-strip-whole.png',
  });
  await page.getByTestId('playalong-play').click();

  await grow.uncheck();
  await expect(page.getByTestId('playalong-grow-now')).toHaveCount(0);
  await expect(page.getByTestId('playalong-grow-by')).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/resume');
        const state = (await res.json()) as {
          playAlong?: Record<string, { grow?: boolean } | undefined>;
        };
        return Object.values(state.playAlong ?? {}).some((prefs) => prefs?.grow === true);
      },
      { timeout: 15_000, message: 'waiting for the server to hold grow off' },
    )
    .toBe(false);
});

async function saveOneBarBit(page: Page, index: number, name: string): Promise<void> {
  const clear = page.getByTestId('playalong-clear-loop');
  if ((await clear.count()) > 0) await clear.click();
  await clickBar(page, index);
  await page.getByRole('button', { name: 'From here' }).click();
  const bar = String(index + 1);
  const strip = page.getByTestId('playalong-bars');
  const cell = Number(await strip.getAttribute('data-cell-width'));
  await strip.click({ position: { x: cell * (index + 1.5), y: 10 } });
  await expect(page.getByTestId('playalong-position')).not.toContainText(`📍 Bar ${bar} ·`);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText(`Bars ${bar}–${bar}`);
  page.once('dialog', (d) => void d.accept(name));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit').filter({ hasText: name })).toHaveCount(1);
}

async function heldPlayAlong(
  page: Page,
  pieceId: string,
): Promise<{
  shufflePasses?: number;
  grow?: boolean;
  ramp?: boolean;
  compact?: boolean;
  rampStep?: number;
} | null> {
  const res = await page.request.get('/api/resume');
  const state = (await res.json()) as {
    playAlong?: Record<
      string,
      | {
          shufflePasses?: number;
          grow?: boolean;
          ramp?: boolean;
          compact?: boolean;
          rampStep?: number;
        }
      | undefined
    >;
  };
  return state.playAlong?.[`${pieceId}/fixture-waltz.mscz`] ?? null;
}

test('shuffle plays each hard bit for its passes, moves on at the wrap without stopping, holds the speed and never repeats a bit', async ({
  page,
}) => {
  const id = await createPiece(page, 'Shuffle Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  const shuffle = page.getByTestId('hard-bits-shuffle');
  await expect(shuffle).toHaveCount(0);

  await saveOneBarBit(page, 0, 'Bar one');
  await expect(shuffle).toBeDisabled();
  await expect(shuffle).toHaveAttribute('title', tips.playAlong.shuffleNeedsTwo);
  await saveOneBarBit(page, 1, 'Bar two');
  await expect(shuffle).toBeEnabled();
  await expect(page.getByTestId('hard-bits-shuffle-passes')).toHaveCount(0);
  await expect(page.getByTestId('hard-bits-shuffle-now')).toHaveCount(0);
  const stopButton = page.getByTestId('playalong-loop').getByTestId('playalong-shuffle-stop');
  await expect(page.getByTestId('playalong-shuffle-stop')).toHaveCount(0);

  await page.getByLabel('Play-along speed').fill('50');
  await page.getByTestId('playalong-ramp').check();
  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('playalong-ramp')).toBeDisabled();
  const passes = page.getByTestId('hard-bits-shuffle-passes');
  await expect(passes).toHaveValue('3');
  await passes.fill('1');
  const now = page.getByTestId('hard-bits-shuffle-now');
  await expect(now).toHaveAttribute('data-pass', '1');
  await expect(now).toContainText('pass 1 of 1');
  const first = (await now.getAttribute('data-bit')) ?? '';
  const firstName = (await now.innerText()).includes('Bar one') ? 'Bar one' : 'Bar two';
  const otherName = firstName === 'Bar one' ? 'Bar two' : 'Bar one';
  const barsOf = (name: string) => (name === 'Bar one' ? 'Bars 1–1' : 'Bars 2–2');
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(firstName));

  await expect(page.getByTestId('playalong-shuffle-stop')).toHaveCount(0);
  await page.getByTestId('playalong-compact').click();
  await expect(
    page.getByTestId('playalong-loop').getByTestId('hard-bits-shuffle-now'),
  ).toBeVisible();
  await expect(stopButton).toBeVisible();
  await expect(stopButton).toHaveText(strings.playAlong.shuffleStop);
  await expect(stopButton).toHaveAttribute('title', tips.playAlong.shuffleStop);
  await page.getByTestId('playalong-compact').click();
  await expect(page.getByTestId('hard-bits').getByTestId('hard-bits-shuffle-now')).toBeVisible();
  await expect(page.getByTestId('playalong-shuffle-stop')).toHaveCount(0);

  await page.getByTestId('playalong-play').click();
  await expect(now).not.toHaveAttribute('data-bit', first, { timeout: 15_000 });
  await expect(now).toContainText(otherName);
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(otherName));
  await expect(now).toHaveAttribute('data-bit', first, { timeout: 15_000 });
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(firstName));
  await expect(page.getByTestId('playalong-speed')).toHaveValue('50');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('playalong-play').click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await expect(now).toHaveAttribute('data-bit', first);

  await page
    .getByTestId('hard-bit')
    .filter({ hasText: otherName })
    .getByRole('button', { name: otherName, exact: true })
    .click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'false');
  await expect(now).toHaveCount(0);
  await expect(passes).toHaveCount(0);
  await expect(page.getByTestId('playalong-ramp')).toBeEnabled();
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(otherName));

  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await passes.fill('3');
  const stoppedOn = (await now.innerText()).includes('Bar one') ? 'Bar one' : 'Bar two';
  await page.getByTestId('playalong-compact').click();
  await expect(stopButton).toBeVisible();
  await stopButton.click();
  await expect(now).toHaveCount(0);
  await expect(page.getByTestId('playalong-shuffle-stop')).toHaveCount(0);
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(stoppedOn));
  await page.getByTestId('playalong-compact').click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'false');
  await expect(passes).toHaveCount(0);
  await expect(page.getByTestId('playalong-ramp')).toBeEnabled();
  await expect(page.getByTestId('playalong-loop')).toContainText(barsOf(stoppedOn));
  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('playalong-clear-loop').click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('playalong-ramp').uncheck();
  await page.getByLabel('Play-along speed').fill('100');
  await page.getByTestId('playalong-countin').check();
  await expect
    .poll(
      async () => {
        const held = await heldPlayAlong(page, id);
        return (held?.shufflePasses ?? 3) === 3 && !(held?.ramp ?? false) && !held?.compact;
      },
      { timeout: 15_000, message: 'waiting for the server to hold the shuffle settings reset' },
    )
    .toBe(true);
});

test('shuffle and grow the loop switch each other off, and a shuffle is never remembered as on', async ({
  page,
}) => {
  const id = await createPiece(page, 'Shuffle Grow Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(waltzMscz());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  await saveOneBarBit(page, 0, 'Bar one');
  await saveOneBarBit(page, 1, 'Bar two');

  const shuffle = page.getByTestId('hard-bits-shuffle');
  const grow = page.getByTestId('playalong-grow');
  await grow.check();
  await expect(page.getByTestId('playalong-grow-by')).toBeVisible();
  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await expect(grow).not.toBeChecked();
  await expect(page.getByTestId('playalong-grow-by')).toHaveCount(0);

  await grow.check();
  await expect(grow).toBeChecked();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('hard-bits-shuffle-now')).toHaveCount(0);

  await grow.uncheck();
  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect(page.getByTestId('hard-bits-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('hard-bits-shuffle-now')).toHaveCount(0);

  await page.getByTestId('playalong-countin').check();
  await expect
    .poll(
      async () => {
        const held = await heldPlayAlong(page, id);
        return !(held?.grow ?? false);
      },
      { timeout: 15_000, message: 'waiting for the server to hold grow off' },
    )
    .toBe(true);
});
