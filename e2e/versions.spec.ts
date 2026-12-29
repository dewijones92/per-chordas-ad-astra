import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeMusicXml, makeToneWav, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { Piece } from '../packages/shared/src/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { commitOnGitHub, eventuallyInRemote, openLibrary } from './support/helpers.ts';
import { crampedControls, outsideTheWindow } from './support/touch.ts';
import { strings } from '../apps/web/src/strings.ts';

const made: string[] = [];
const PIANO_IS_READY = { timeout: 30_000 };

const PLAYED = {
  format: 'pcaa-performance',
  version: 1,
  title: 'Invented waltz, played',
  origin: 'original',
  piano: 'salamander-v3',
  seconds: 9,
  room: 0.2,
  level: 1,
  limiter: [],
  columns: ['start', 'end', 'pitch', 'velocity'],
  notes: [
    [0.1, 0.9, 43, 50],
    [0.12, 0.6, 71, 80],
    [0.6, 1.1, 59, 40],
    [0.6, 1.1, 62, 42],
    [0.62, 2.1, 67, 84],
    [1.1, 1.6, 59, 38],
    [1.1, 1.6, 62, 40],
    [1.6, 3.1, 50, 52],
    [2.12, 3.1, 69, 78],
    [3.1, 3.9, 43, 48],
    [3.12, 3.6, 71, 76],
    [3.6, 4.1, 59, 40],
    [3.6, 4.1, 62, 41],
    [3.62, 4.6, 67, 82],
    [4.1, 4.6, 59, 37],
    [4.1, 4.6, 62, 39],
    [4.58, 4.66, 74, 70],
    [4.64, 4.8, 72, 80],
    [4.78, 4.95, 71, 74],
    [4.95, 5.12, 69, 70],
    [5.1, 7, 55, 45],
    [5.12, 7, 67, 72],
  ],
};

async function putOnGitHub(page: Page, id: string, title: string): Promise<void> {
  made.push(id);
  const piece = Piece.parse({
    id,
    title,
    about: 'A waltz made for guitar, moved to the piano',
    tracks: [
      { file: 'easy.wav', name: 'Easy, played' },
      { file: 'backing.wav', name: 'Backing track' },
    ],
    originalKey: { fifths: 1, minor: false },
    music: [
      {
        file: 'easy.musicxml',
        name: 'Easy version',
        about: 'The tune in the right hand, no big stretches',
        level: 'easy',
        recording: 'easy.wav',
        performance: 'easy.performance.json',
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
      { file: 'full.musicxml', name: 'Full version', level: 'hard' },
      { file: 'plain.musicxml', name: 'Plain version' },
    ],
    createdAt: '2026-12-28T09:00:00.000Z',
    updatedAt: '2026-12-28T09:00:00.000Z',
  });
  await commitOnGitHub(`Put '${title}' in by hand`, (dir) => {
    const home = join(dir, 'pieces', id);
    for (const kind of ['music', 'tracks']) mkdirSync(join(home, kind), { recursive: true });
    for (const { file } of piece.music)
      writeFileSync(join(home, 'music', file), makeMusicXml(PIANO_WALTZ));
    writeFileSync(join(home, 'music', 'easy.performance.json'), JSON.stringify(PLAYED));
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

test('a piece put on GitHub by hand arrives with its versions and their checks, and every one can be heard', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await putOnGitHub(page, 'outside-waltz', 'Outside Waltz');
  await page.goto('/piece/outside-waltz');
  await expect(page.getByTestId('version-card')).toHaveCount(3);

  const easy = version(page, 'easy.musicxml');
  await expect(easy.getByTestId('version-level')).toHaveText(strings.versions.levels.easy);
  await expect(easy.getByTestId('version-about')).toContainText('no big stretches');
  await expect(easy.getByTestId('version-open-check')).toContainText('Bar 3 sounds muddy');
  await expect(easy.getByTestId('version-check').first()).toBeHidden();
  await expect(easy.getByTestId('version-checks-summary')).toHaveText(
    strings.versions.checks(3, '28 Dec 2026'),
  );
  await easy.getByTestId('version-checks-summary').click();
  const checks = easy.getByTestId('version-check');
  await expect(checks).toHaveCount(3);
  await expect(checks.first()).toContainText('Bar counter');
  await expect(checks.nth(1)).toContainText(strings.versions.kinds.agent('Second review'));
  await expect(checks.nth(1)).toContainText(strings.versions.results.fixed);

  const plain = version(page, 'plain.musicxml');
  await expect(plain.getByTestId('version-checks')).toHaveCount(0);
  await expect(listen(plain)).toBeVisible();

  await easy.getByRole('button', { name: 'Easy version', exact: true }).click();
  const full = version(page, 'full.musicxml');
  await expect(easy.getByTestId('version-plays')).toHaveText(strings.versions.plays.original);
  await expect(full.getByTestId('version-plays')).toHaveText(strings.versions.plays.score);

  await listen(easy).click();
  await expect(listen(easy)).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
  await expect(easy.getByTestId('version-time')).toContainText('0:09');
  await listen(full).click();
  await expect(listen(full)).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
  await expect(listen(easy)).toHaveAttribute('data-phase', 'idle');
  await listen(plain).click();
  await expect(listen(plain)).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
  await expect(listen(full)).toHaveAttribute('data-phase', 'idle');
  await listen(plain).click();
  await expect(listen(plain)).toHaveAttribute('data-phase', 'idle');

  const play = page.getByTestId('playalong-play');
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await listen(easy).click();
  await expect(play).toHaveAttribute('aria-pressed', 'false');
  await expect(listen(easy)).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
  await play.click();
  await expect(play).toHaveAttribute('aria-pressed', 'true');
  await expect(listen(easy)).toHaveAttribute('data-phase', 'idle');
});

test('Play-along says it plays like a person and from what, and remembers Plain', async ({
  page,
}) => {
  await putOnGitHub(page, 'human-waltz', 'Human Waltz');
  await page.goto('/piece/human-waltz');
  const { playedBy } = strings.playAlong;
  const style = page.getByTestId('playalong-play-style');
  const note = page.getByTestId('playalong-play-style-note');
  await version(page, 'easy.musicxml')
    .getByRole('button', { name: 'Easy version', exact: true })
    .click();
  await expect(style.locator('[data-choice="person"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveText(playedBy.performance(PLAYED.notes.length, PLAYED.notes.length));
  await style.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/plays-like-a-person.png' });

  await version(page, 'full.musicxml')
    .getByRole('button', { name: 'Full version', exact: true })
    .click();
  await expect(note).toHaveText(playedBy.app(true, true));
  await style.locator('[data-choice="written"]').click();
  await expect(note).toHaveText(playedBy.plain);
  await page.reload();
  await expect(style.locator('[data-choice="written"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveText(playedBy.plain);
});

test('the question which one to play says each key in words, and one press moves every version to the learning key', async ({
  page,
}) => {
  await putOnGitHub(page, 'keyed-waltz', 'Keyed Waltz');
  await page.goto('/piece/keyed-waltz/versions');
  await expect(page.getByTestId('choose-version')).toContainText(strings.versions.choose);
  const lines = page.getByTestId('key-line');
  await expect(lines).toHaveCount(3);
  for (const line of await lines.all())
    await expect(line).toContainText(strings.musicKeys.original('G major'));
  await page.screenshot({ path: 'evidence/choose-version-laptop.png' });

  const saves: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') saves.push(request.url());
  });
  await page.locator('[data-key-choice="learning"]').click();
  for (const line of await lines.all())
    await expect(line).toContainText(strings.musicKeys.moved('C major', 'G major', 5));
  const saved = Piece.parse(
    JSON.parse(
      await eventuallyInRemote('pieces/keyed-waltz/piece.json', (text) =>
        text.includes('"transpose": 5'),
      ),
    ),
  );
  expect(saved.music.map((m) => m.transpose)).toEqual([5, 5, 5]);
  expect(saves).toHaveLength(1);

  await version(page, 'full.musicxml').getByTestId('version-open').click();
  await expect(page).toHaveURL(/\/piece\/keyed-waltz$/);
  await expect(page.getByTestId('playalong-key')).toContainText('C major');
  await expect(page.getByTestId('playalong').getByTestId('key-line')).toContainText(
    strings.musicKeys.moved('C major', 'G major', 5),
  );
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
  expect(saved.music[0]?.performance).toBe('easy.performance.json');
  expect(saved.music[1]).toMatchObject({ level: 'hard' });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a piece with several versions asks which one to play, opens it, and leads back to the choice', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await putOnGitHub(page, 'chosen-waltz', 'Chosen Waltz');
    await openLibrary(page);
    const card = page.getByTestId('piece-card').filter({ hasText: 'Chosen Waltz' });
    await expect(card.getByTestId('piece-card-versions')).toHaveText(strings.library.versions(3));
    await expect(card.getByTestId('piece-card-tracks')).toHaveText(strings.library.tracks(1));
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'evidence/phone-library-counts.png' });

    await card.getByRole('link').tap();
    await expect(page).toHaveURL(/\/piece\/chosen-waltz\/versions$/);
    const choice = page.getByTestId('choose-version');
    await expect(choice).toContainText(strings.versions.choose);
    await expect(page.getByTestId('carry-on')).toHaveCount(0);
    await expect(choice.getByTestId('key-line').first()).toContainText('G major');
    await page.screenshot({ path: 'evidence/phone-choose-version.png' });
    expect(await outsideTheWindow(page, ['[data-testid="choose-version"] h2'])).toEqual([]);
    expect(await crampedControls(page, '[data-testid="choose-version"]')).toEqual([]);

    const full = version(page, 'full.musicxml');
    await listen(full).tap();
    await expect(listen(full)).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
    await listen(full).tap();
    await expect(listen(full)).toHaveAttribute('data-phase', 'idle');

    await full.getByTestId('version-open').tap();
    await expect(page).toHaveURL(/\/piece\/chosen-waltz$/);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
    await page.getByTestId('piece-versions').tap();
    await expect(choice).toBeVisible();
    await expect(page.getByTestId('carry-on')).toHaveText(strings.versions.carryOn('Full version'));
    await page.getByTestId('carry-on').tap();
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  });

  test('the version cards fit the tools sheet and can be read and changed by finger', async ({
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
    await easy.getByTestId('version-checks-summary').tap();
    await expect(easy.getByTestId('version-check').first()).toBeVisible();
    await easy.getByTestId('version-edit').tap();
    await expect(easy.getByTestId('version-about-input')).toBeVisible();

    const box = await easy.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    expect(await outsideTheWindow(page, ['[data-testid="piece-tools"]'])).toEqual([]);
  });
});
