import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeMusicXml, makeToneWav, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { Piece } from '../packages/shared/src/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { commitOnGitHub, eventuallyInRemote, settledBox } from './support/helpers.ts';
import { outsideTheWindow } from './support/touch.ts';
import { strings } from '../apps/web/src/strings.ts';

const made: string[] = [];

async function putOnGitHub(page: Page, id: string, title: string): Promise<void> {
  made.push(id);
  const piece = Piece.parse({
    id,
    title,
    about: 'A waltz made for guitar, moved to the piano',
    tracks: [
      { file: 'easy.wav', name: 'Easy, played' },
      { file: 'full.wav', name: 'Full, played' },
    ],
    music: [
      {
        file: 'easy.musicxml',
        name: 'Easy version',
        about: 'The tune in the right hand, no big stretches',
        level: 'easy',
        recording: 'easy.wav',
        checks: [
          {
            on: '2026-12-20',
            by: 'Listening test',
            kind: 'person',
            result: 'open',
            note: 'Bar 3 sounds muddy with the pedal down',
          },
          {
            on: '2026-12-27',
            by: 'Second review',
            kind: 'agent',
            result: 'fixed',
            note: 'Found five clashes in the left hand; all moved',
          },
          {
            on: '2026-12-28',
            by: 'Bar counter',
            kind: 'program',
            result: 'passed',
            note: 'Every bar adds up',
          },
        ],
      },
      { file: 'full.musicxml', name: 'Full version', level: 'hard', recording: 'full.wav' },
      { file: 'plain.musicxml', name: 'Plain version', recording: 'missing.wav' },
    ],
    createdAt: '2026-12-28T09:00:00.000Z',
    updatedAt: '2026-12-28T09:00:00.000Z',
  });
  await commitOnGitHub(`Put '${title}' in by hand`, (dir) => {
    const home = join(dir, 'pieces', id);
    for (const kind of ['music', 'tracks']) mkdirSync(join(home, kind), { recursive: true });
    for (const { file } of piece.music)
      writeFileSync(join(home, 'music', file), makeMusicXml(PIANO_WALTZ));
    for (const { file } of piece.tracks)
      writeFileSync(join(home, 'tracks', file), makeToneWav({ frequencyHz: 196, seconds: 10 }));
    writeFileSync(join(home, 'piece.json'), `${JSON.stringify(piece, null, 2)}\n`);
  });
  await expect
    .poll(
      async () => {
        const all = (await (await page.request.get('/api/pieces')).json()) as { id: string }[];
        return all.some((p) => p.id === id);
      },
      { timeout: 20_000, message: `waiting for ${id} to be picked up from GitHub` },
    )
    .toBe(true);
}

const version = (page: Page, file: string) =>
  page.locator(`[data-testid="version-card"][data-file="${file}"]`);
const listen = (card: Locator) => card.getByTestId('version-listen');

test.afterEach(async ({ page }) => {
  for (const id of made.splice(0)) await page.request.delete(`/api/pieces/${id}`);
});

test('a piece put on GitHub by hand arrives with its versions, their checks and recordings that play one at a time', async ({
  page,
}) => {
  await putOnGitHub(page, 'outside-waltz', 'Outside Waltz');
  await page.goto('/piece/outside-waltz');
  await expect(page.getByTestId('version-card')).toHaveCount(3);

  const easy = version(page, 'easy.musicxml');
  await expect(easy.getByTestId('version-level')).toHaveText(strings.versions.levels.easy);
  await expect(easy.getByTestId('version-about')).toContainText('no big stretches');
  await expect(easy.getByTestId('version-checks-summary')).toHaveText(
    strings.versions.checks(3, '28 Dec 2026'),
  );
  await expect(easy.getByTestId('version-latest-note')).toContainText('Every bar adds up');
  await expect(easy.getByTestId('version-open-check')).toBeVisible();
  await expect(easy.getByTestId('version-open-check')).toContainText('Bar 3 sounds muddy');
  await expect(easy.getByTestId('version-check').first()).toBeHidden();
  await easy.getByTestId('version-all-checks').click();
  const checks = easy.getByTestId('version-check');
  await expect(checks).toHaveCount(3);
  await expect(checks.first()).toContainText('Bar counter');
  await expect(checks.nth(1)).toContainText(strings.versions.kinds.agent('Second review'));
  await expect(checks.nth(1)).toContainText(strings.versions.results.fixed);

  const plain = version(page, 'plain.musicxml');
  await expect(plain.getByTestId('version-checks')).toHaveCount(0);
  await expect(listen(plain)).toHaveCount(0);

  await easy.getByRole('button', { name: 'Easy version', exact: true }).click();
  await settledBox(page);
  await easy.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/version-cards.png' });

  const full = version(page, 'full.musicxml');
  await listen(easy).click();
  await expect(listen(easy)).toHaveAttribute('data-phase', 'playing');
  await expect(easy.getByTestId('version-time')).toContainText('0:10');
  await listen(full).click();
  await expect(listen(full)).toHaveAttribute('data-phase', 'playing');
  await expect(listen(easy)).toHaveAttribute('data-phase', 'idle');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect(listen(full)).toHaveAttribute('data-phase', 'idle');
});

test('what a version is like and how hard it is can be changed, and its checks and recording stay', async ({
  page,
}) => {
  await putOnGitHub(page, 'described-waltz', 'Described Waltz');
  await page.goto('/piece/described-waltz');
  const easy = version(page, 'easy.musicxml');
  await easy.getByTestId('version-edit').click();
  await easy.getByTestId('version-about-input').fill('Good for a first evening');
  await easy.getByTestId('version-level-input').selectOption('first');
  await easy.getByTestId('version-save').click();
  await expect(easy.getByTestId('version-form')).toHaveCount(0);
  await expect(easy.getByTestId('version-about')).toHaveText('Good for a first evening');

  await page.reload();
  await expect(easy.getByTestId('version-about')).toHaveText('Good for a first evening');
  await expect(easy.getByTestId('version-level')).toHaveText(strings.versions.levels.first);
  const saved = Piece.parse(
    JSON.parse(
      await eventuallyInRemote('pieces/described-waltz/piece.json', (text) =>
        text.includes('Good for a first evening'),
      ),
    ),
  );
  expect(saved.music[0]).toMatchObject({ level: 'first', recording: 'easy.wav' });
  expect(saved.music[0]?.checks).toHaveLength(3);
  expect(saved.music[1]).toMatchObject({ level: 'hard', recording: 'full.wav' });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the version cards fit the tools sheet and can be read, played and changed by finger', async ({
    page,
  }) => {
    await putOnGitHub(page, 'pocket-waltz', 'Pocket Waltz');
    await page.goto('/piece/pocket-waltz');
    await page.getByTestId('piece-tools-button').tap();
    await expect(page.getByTestId('piece-tools')).toBeVisible();
    await page.getByTestId('piece-about-shown').locator('summary').tap();
    await expect(page.getByTestId('piece-about-text')).toContainText('moved to the piano');

    const easy = version(page, 'easy.musicxml');
    await easy.scrollIntoViewIfNeeded();
    await easy.getByTestId('version-all-checks').tap();
    await expect(easy.getByTestId('version-check').first()).toBeVisible();
    await listen(easy).tap();
    await expect(listen(easy)).toHaveAttribute('data-phase', 'playing');
    await listen(easy).tap();
    await expect(listen(easy)).toHaveAttribute('data-phase', 'idle');
    const head = await page.getByTestId('dock-head').boundingBox();
    const room = (head?.height ?? 0) + 8;
    await easy.evaluate((card, px) => {
      card.style.scrollMarginTop = `${String(px)}px`;
      card.scrollIntoView({ block: 'start' });
    }, room);
    await page.screenshot({ path: 'evidence/phone-version-cards.png' });
    await easy.getByTestId('version-edit').tap();
    await expect(easy.getByTestId('version-about-input')).toBeVisible();

    const box = await easy.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    expect(await outsideTheWindow(page, ['[data-testid="piece-tools"]'])).toEqual([]);
  });
});
