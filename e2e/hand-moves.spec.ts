import { GUITAR_STYLE_WALTZ, makeMscx, zipScore } from '../packages/fixtures/src/index.ts';
import { HandMoves } from '../packages/shared/src/index.ts';
import { expect, test } from '@playwright/test';
import {
  clickNote,
  createPiece,
  eventuallyInRemote,
  pressedKeys,
  remoteFile,
  remoteLog,
} from './support/helpers.ts';
import { strings, units } from '../apps/web/src/strings.ts';

const LEFT = '#13b9a6';
const RIGHT = '#6d3df2';

const chordScore = () => ({
  name: 'Hand Chord.mscz',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(
    zipScore(
      'hand-chord.mscx',
      makeMscx(
        {
          ...GUITAR_STYLE_WALTZ,
          measures: [
            {
              staves: [
                [{ pitches: [76], dur: 'half', dots: 1 }],
                [{ pitches: [52, 55], dur: 'half', dots: 1 }],
              ],
            },
          ],
        },
        '4.50',
      ),
    ),
  ),
});

const AS_SPLIT = { '52': LEFT, '55': LEFT, '76': RIGHT };

test('one note goes to the other hand, stays there after a reload, and Auto hand gives it back', async ({
  page,
}) => {
  await createPiece(page, 'Hand Moves Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(chordScore());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);
  await expect(page.getByTestId('hand-move-bar')).toHaveCount(0);

  await clickNote(page, 76);
  await expect(page.getByTestId('hand-move-bar')).toBeVisible();
  await expect(page.getByTestId('hand-current')).toHaveText(strings.playAlong.handNames.right);
  await expect(page.getByTestId('hand-other-chord')).toHaveCount(0);
  await expect(page.getByTestId('hand-auto-note')).toHaveCount(0);

  await page.getByTestId('hand-other-note').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect.poll(() => pressedKeys(page)).toEqual({ ...AS_SPLIT, '76': LEFT });
  await expect(page.getByTestId('hand-current')).toHaveText(strings.playAlong.handNames.left);
  await expect(page.getByTestId('hand-auto-note')).toBeVisible();

  const saved = await eventuallyInRemote('pieces/hand-moves-study/hands.json', (t) =>
    t.includes('"left"'),
  );
  expect(HandMoves.parse(JSON.parse(saved)).files['hand-chord.mscz']).toEqual({
    s0m0t0p76: 'left',
  });
  expect(remoteLog('%B').join('\n')).toContain(
    `Left hand for ${units.noteInBar('E5', 1)} of 'Hand Moves Study'`,
  );

  await page.reload();
  await expect.poll(() => pressedKeys(page)).toEqual({ ...AS_SPLIT, '76': LEFT });

  await clickNote(page, 76);
  await page.getByTestId('hand-auto-note').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);
  await expect(page.getByTestId('hand-auto-note')).toHaveCount(0);
  await eventuallyInRemote('pieces/hand-moves-study/hands.json', (t) => !t.includes('"left"'));
  expect(remoteLog('%B').join('\n')).toContain(
    `Auto hand for ${units.noteInBar('E5', 1)} of 'Hand Moves Study'`,
  );
});

test('a chord goes to the other hand in one request, and Auto chord gives back only the notes that were moved', async ({
  page,
}) => {
  await createPiece(page, 'Hand Chord Study', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(chordScore());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);

  await clickNote(page, 52);
  await expect(page.getByTestId('hand-current')).toHaveText(strings.playAlong.handNames.left);
  const puts: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().includes('/hands/')) puts.push(r.postData() ?? '');
  });
  await page.getByTestId('hand-other-chord').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect.poll(() => pressedKeys(page)).toEqual({ '52': RIGHT, '55': RIGHT, '76': RIGHT });
  expect(puts).toHaveLength(1);
  expect(JSON.parse(puts[0] ?? '{}')).toMatchObject({
    notes: [
      { note: 's1m0t0p52', hand: 'right' },
      { note: 's1m0t0p55', hand: 'right' },
    ],
  });

  const saved = await eventuallyInRemote('pieces/hand-chord-study/hands.json', (t) =>
    t.includes('s1m0t0p55'),
  );
  expect(HandMoves.parse(JSON.parse(saved)).files['hand-chord.mscz']).toEqual({
    s1m0t0p52: 'right',
    s1m0t0p55: 'right',
  });
  expect(remoteLog('%B').join('\n')).toContain(
    `Right hand for ${units.noteAndMore(units.noteInBar('E3', 1), 1)} of 'Hand Chord Study'`,
  );

  await page.reload();
  await expect.poll(() => pressedKeys(page)).toEqual({ '52': RIGHT, '55': RIGHT, '76': RIGHT });

  await clickNote(page, 52);
  await expect(page.getByTestId('hand-auto-chord')).toBeVisible();
  await page.getByTestId('hand-auto-chord').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);
  await eventuallyInRemote('pieces/hand-chord-study/hands.json', (t) => !t.includes('s1m0t0p5'));
});

test('a hand that could not be saved goes back to the last saved one and says why', async ({
  page,
}) => {
  await createPiece(page, 'Hand Fails', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles(chordScore());
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);
  await clickNote(page, 76);
  await expect(page.getByTestId('hand-move-bar')).toBeVisible();

  await page.route('**/api/pieces/*/hands/**', async (route) => {
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: '{"error":"disk"}',
    });
  });
  await page.getByTestId('hand-other-note').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(
    strings.playAlong.handSaveFailed('disk'),
  );
  await expect.poll(() => pressedKeys(page)).toEqual(AS_SPLIT);
  await expect(page.getByTestId('hand-current')).toHaveText(strings.playAlong.handNames.right);
  expect(remoteFile('pieces/hand-fails/hands.json')).toBeNull();

  await page.unroute('**/api/pieces/*/hands/**');
  await page.getByTestId('hand-other-note').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect.poll(() => pressedKeys(page)).toEqual({ ...AS_SPLIT, '76': LEFT });
});

test('a note picked on the stave moves to the other hand, and the grand staff draws it there', async ({
  page,
}) => {
  await createPiece(page, 'Stave Hand Moves', { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Guitar Style.mscz',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipScore('gs.mscx', makeMscx(GUITAR_STYLE_WALTZ, '4.50'))),
  });
  const svg = page.getByTestId('notation-svg');
  await expect(svg.locator('g.staff')).toHaveCount(2, { timeout: 20_000 });
  const bassNotes = svg.locator('g.measure').first().locator('g.staff').nth(1).locator('g.note');
  const trebleNotes = svg.locator('g.measure').first().locator('g.staff').first().locator('g.note');
  await expect(bassNotes).toHaveCount(1);
  const trebleBefore = await trebleNotes.count();

  await bassNotes.locator('g.notehead').first().click();
  await expect(page.getByTestId('hand-move-bar')).toBeVisible();
  await expect(page.getByTestId('hand-current')).toHaveText(strings.playAlong.handNames.left);
  await page.getByTestId('hand-other-note').click();
  await expect(page.getByTestId('hand-save-status')).toHaveText(strings.playAlong.handSaved);
  await expect(bassNotes).toHaveCount(0, { timeout: 20_000 });
  await expect(trebleNotes).toHaveCount(trebleBefore + 1);
  await eventuallyInRemote('pieces/stave-hand-moves/hands.json', (t) => t.includes('"right"'));
});
