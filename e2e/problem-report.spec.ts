import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { strings } from '../apps/web/src/strings.ts';
import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { ProblemReport, ProblemReportKey } from '../packages/shared/src/index.ts';
import { createPiece, settledBox } from './support/helpers.ts';
import type { ReportStubMode, ReportStubState } from './support/report-stub.ts';
import { crampedControls, outsideTheWindow, type Box } from './support/touch.ts';

const FLOAT = '[data-testid="problem-float"]';
const TOOLS = '[data-testid="piece-tools"]';
const PIANO_IS_READY = { timeout: 30_000 };

const waltz = {
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
};

const standIn = () =>
  readFileSync(join(import.meta.dirname, '.tmp', 'run', 'report-stub-origin.txt'), 'utf8');

async function reportBox(page: Page, step: 'start' | 'mode', mode: ReportStubMode): Promise<void> {
  const res = await page.request.get(`${standIn()}/__${step}?mode=${mode}`);
  expect(res.ok()).toBe(true);
}

async function arrived(page: Page): Promise<ReportStubState> {
  return (await (await page.request.get(`${standIn()}/__reports`)).json()) as ReportStubState;
}

async function boxOf(part: Locator): Promise<Box> {
  const box = await part.boundingBox();
  if (!box) throw new Error(`${String(part)} is not on the screen`);
  return box;
}

const apart = (a: Box, b: Box): boolean =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

async function openPiece(page: Page, title: string, versions = 1): Promise<string> {
  const id = await createPiece(page, title);
  for (let n = 1; n <= versions; n++) {
    const uploaded = page.waitForResponse(
      (response) => response.request().method() !== 'GET' && response.url().includes('/music'),
    );
    await page
      .getByTestId('upload-music')
      .setInputFiles({ ...waltz, name: `Waltz ${String(n)}.musicxml` });
    expect((await uploaded).ok()).toBe(true);
    await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  }
  return id;
}

const float = (page: Page) => page.getByTestId('problem-float');
const canvas = (page: Page) => page.getByTestId('playalong-canvas');
const position = async (page: Page) => Number(await canvas(page).getAttribute('data-position'));

async function startFromTheTools(page: Page): Promise<void> {
  await page.getByTestId('piece-tools-button').tap();
  await page.getByTestId('problem-record').tap();
  await expect(float(page)).toHaveAttribute('data-state', 'recording');
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ page }) => {
  await reportBox(page, 'start', 'ok');
});

test('a crackle on a phone is recorded over a playing piece and reaches the report box, measured and marked', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await openPiece(page, 'Crackling Waltz');
  await settledBox(page);
  const before = await boxOf(canvas(page));

  await page.getByTestId('piece-tools-button').tap();
  const start = page.getByTestId('problem-start');
  await start.scrollIntoViewIfNeeded();
  await expect(start).toContainText(strings.problem.collects(10));
  expect(await crampedControls(page, TOOLS)).toEqual([]);
  await start.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'evidence/problem-start.png' });
  await page.getByTestId('problem-record').tap();
  await expect(page.getByTestId('piece-tools')).toBeHidden();
  await expect(float(page)).toHaveAttribute('data-state', 'recording');

  await page.getByTestId('playalong-play').tap();
  await expect.poll(() => position(page), PIANO_IS_READY).toBeGreaterThan(1);
  await page.getByTestId('problem-mark').tap();
  await expect(page.getByTestId('problem-mark')).toHaveText(strings.problem.marked(1));
  await expect(page.getByTestId('problem-time')).toContainText(/0:0[3-9]|0:[1-5]\d/);
  await page.screenshot({ path: 'evidence/problem-recording.png' });

  expect(await boxOf(canvas(page))).toEqual(before);
  expect(await outsideTheWindow(page, [FLOAT])).toEqual([]);
  expect(await crampedControls(page, FLOAT)).toEqual([]);
  const bar = await boxOf(float(page));
  for (const part of ['piece-bar', 'playalong-play', 'playalong-bars'])
    expect(apart(bar, await boxOf(page.getByTestId(part))), `the bar covers ${part}`).toBe(true);

  await page.getByTestId('playalong-play').tap();
  await page.locator('.piece-head a').first().tap();
  await expect(page.getByTestId('new-piece')).toBeVisible();
  await expect(page.getByTestId('problem-mark')).toHaveText(strings.problem.marked(1));
  await page.goBack();
  await expect(canvas(page)).toBeVisible();
  await page.getByTestId('problem-stop').tap();
  await expect(page.getByTestId('problem-sent')).toHaveText(strings.problem.sent('stand-in-1'));
  expect(await crampedControls(page, FLOAT)).toEqual([]);
  await page.screenshot({ path: 'evidence/problem-sent.png' });

  const { kept } = await arrived(page);
  expect(kept).toHaveLength(1);
  expect(ProblemReportKey.safeParse(kept[0]?.key).success).toBe(true);
  expect(kept[0]?.report).toMatchObject({
    app: 'per-chordas-ad-astra',
    kind: 'piano-recording',
    serverVersion: 'e2e',
  });
  const report = ProblemReport.parse(kept[0]?.report);
  expect(report.appVersion).toMatch(/^piano /);
  expect(report.facts.layout).toBe('phone');
  expect(report.marks).toHaveLength(1);
  expect(report.stoppedBy).toBe('person');
  const [first] = report.events;
  expect(Date.parse(first?.at ?? '')).toBeLessThan(Date.parse(report.startedAt));
  expect(report.events.some(({ message }) => message.includes('dewidebug'))).toBe(true);
  expect(report.events.filter(({ tag }) => tag === 'mark')).toHaveLength(1);
  const players = report.samples.flatMap((sample) => sample.players);
  expect(players.some(({ playing, timerTicks }) => playing && timerTicks > 10)).toBe(true);
  expect(players.some(({ notesScheduled }) => notesScheduled > 0)).toBe(true);
  expect(players.some(({ loudest }) => loudest !== null && loudest > 0)).toBe(true);
  const sounds = report.samples.flatMap((sample) => sample.sounds);
  expect(sounds.some(({ sound, state }) => sound === 'play-along' && state === 'running')).toBe(
    true,
  );

  await page.getByTestId('problem-close').tap();
  await expect(float(page)).toHaveCount(0);
});

test('a recording that cannot be sent is kept through a new start and arrives once, under one key', async ({
  page,
}) => {
  await reportBox(page, 'mode', 'down');
  await openPiece(page, 'Unsent Waltz');
  await startFromTheTools(page);
  await page.getByTestId('problem-mark').tap();
  await page.getByTestId('problem-stop').tap();
  await expect(float(page)).toHaveAttribute('data-state', 'waiting');
  await expect(float(page)).toContainText(strings.problem.kept);
  expect(await crampedControls(page, FLOAT)).toEqual([]);
  expect((await arrived(page)).kept).toHaveLength(0);

  await reportBox(page, 'mode', 'answer-lost');
  await float(page).getByTestId('problem-send-again').tap();
  await expect.poll(async () => (await arrived(page)).kept.length).toBe(1);
  await expect(float(page).getByTestId('problem-send-again')).toBeEnabled();
  await expect(float(page)).toHaveAttribute('data-state', 'waiting');

  await page.goto('/tools');
  await expect(page.getByTestId('problem-waiting')).toContainText(strings.problem.waiting(1));
  await expect.poll(async () => (await arrived(page)).asked.length).toBe(3);
  await expect(page.getByTestId('problem-send-again')).toBeEnabled();

  await reportBox(page, 'mode', 'ok');
  await page.reload();
  await expect(page.getByTestId('problem-record')).toBeVisible();
  await expect.poll(async () => (await arrived(page)).asked.length).toBe(4);
  await expect(page.getByTestId('problem-waiting')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('problem-record')).toBeVisible();

  const { kept, asked } = await arrived(page);
  expect(kept).toHaveLength(1);
  expect(asked).toHaveLength(4);
  expect(new Set(asked)).toEqual(new Set([kept[0]?.key]));
  expect(ProblemReport.parse(kept[0]?.report).marks).toHaveLength(1);
});

test('on the page with all versions a recording measures Listen, and its bar lets every card be reached', async ({
  page,
}) => {
  const id = await openPiece(page, 'Measured Waltz', 2);
  await page.goto(`/piece/${id}/versions`);
  const chooser = page.getByTestId('choose-version');
  await expect(chooser).toBeVisible();
  await startFromTheTools(page);
  const listen = chooser.getByTestId('version-listen').first();
  await listen.scrollIntoViewIfNeeded();
  await listen.tap();
  await expect(listen).toHaveAttribute('data-phase', 'playing', PIANO_IS_READY);
  await expect(page.getByTestId('problem-time')).toContainText(/0:0[3-9]|0:[1-5]\d/);
  expect(apart(await boxOf(float(page)), await boxOf(page.getByTestId('piece-bar')))).toBe(true);
  await chooser.evaluate((list) => {
    list.scrollTo(0, list.scrollHeight);
  });
  expect(
    apart(await boxOf(float(page)), await boxOf(chooser.getByTestId('version-how'))),
    'the bar covers the end of the list',
  ).toBe(true);
  await page.getByTestId('problem-stop').tap();
  await expect(page.getByTestId('problem-sent')).toBeVisible();
  const report = ProblemReport.parse((await arrived(page)).kept[0]?.report);
  const heard = report.samples.flatMap((sample) => sample.players);
  expect(heard.some(({ sound, playing }) => sound === 'listen' && playing)).toBe(true);
});

test('a page that is stuck and errors nobody caught are in the report, also when the page is left while recording', async ({
  page,
}) => {
  await openPiece(page, 'Interrupted Waltz');
  await startFromTheTools(page);
  await page.getByTestId('playalong-play').tap();
  await expect.poll(() => position(page), PIANO_IS_READY).toBeGreaterThan(0.5);
  await page.evaluate(() => {
    setTimeout(() => {
      const until = performance.now() + 400;
      while (performance.now() < until);
      console.info('dewidebug asked https://example.com/a?token=hush for some.one@example.com');
    });
    setTimeout(() => {
      throw new Error('broken on purpose');
    });
    void Promise.reject(new Error('refused on purpose'));
  });
  await expect(page.getByTestId('problem-time')).toContainText(/0:0[4-9]|0:[1-5]\d/);
  await page.goto('/tools');
  await expect.poll(async () => (await arrived(page)).kept.length).toBe(1);
  await expect(page.getByTestId('problem-record')).toBeVisible();
  await expect(page.getByTestId('problem-waiting')).toHaveCount(0);

  const { kept } = await arrived(page);
  const report = ProblemReport.parse(kept[0]?.report);
  expect(report.stoppedBy).toBe('page-closed');
  const crashes = report.events.filter(({ tag }) => tag === 'crash').map(({ message }) => message);
  expect(crashes.join('\n')).toContain('broken on purpose');
  expect(crashes.join('\n')).toContain('refused on purpose');
  const all = JSON.stringify(kept[0]?.report);
  expect(all).toContain('https://example.com/a?[removed]');
  expect(all).not.toContain('hush');
  expect(all).not.toContain('some.one');
  const longest = (kind: 'longTasks' | 'longFrames') =>
    Math.max(
      ...report.samples.map(({ [kind]: slow }) => (typeof slow === 'string' ? -1 : slow.longestMs)),
    );
  expect(longest('longTasks')).toBeGreaterThanOrEqual(390);
  expect(longest('longFrames')).toBeGreaterThanOrEqual(390);
  const lateness = report.samples.flatMap(({ players }) =>
    players.map(({ timerWorstLateMs }) => timerWorstLateMs),
  );
  expect(Math.max(...lateness)).toBeGreaterThan(300);
});

test('a recording stopped without a network goes by itself when the network is back', async ({
  page,
  context,
}) => {
  await openPiece(page, 'Offline Waltz');
  await startFromTheTools(page);
  await context.setOffline(true);
  await page.getByTestId('problem-stop').tap();
  await expect(float(page)).toHaveAttribute('data-state', 'waiting');
  expect((await arrived(page)).asked).toHaveLength(0);
  await context.setOffline(false);
  await expect(page.getByTestId('problem-sent')).toHaveText(strings.problem.sent('stand-in-1'));
  expect((await arrived(page)).kept).toHaveLength(1);
});
