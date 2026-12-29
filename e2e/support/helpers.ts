import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { makePdf, makeToneWav, type FixtureMark } from '../../packages/fixtures/src/index.ts';
import { expect, type Page } from '@playwright/test';
import { TodayFacts } from '../../packages/shared/src/index.ts';
import { strings } from '../../apps/web/src/strings.ts';

export const remote = join(import.meta.dirname, '..', '.tmp', 'run', 'remote.git');

export function remoteFile(path: string): string | null {
  try {
    return execFileSync('git', ['--git-dir', remote, 'show', `main:${path}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

export function remoteLog(format = '%s'): string[] {
  return execFileSync('git', ['--git-dir', remote, 'log', `--format=${format}`, 'main'], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n');
}

export async function eventuallyInRemote(
  path: string,
  predicate: (text: string) => boolean = () => true,
): Promise<string> {
  const seen = { text: '' };
  await expect
    .poll(
      () => {
        const text = remoteFile(path);
        if (text === null) return false;
        seen.text = text;
        return predicate(text);
      },
      { timeout: 15_000, message: `waiting for ${path} in the remote` },
    )
    .toBe(true);
  return seen.text;
}

export async function commitOnGitHub(
  message: string,
  change: (dir: string) => void,
): Promise<void> {
  await expect(() => {
    const dir = mkdtempSync(join(dirname(remote), 'outside-'));
    const git = (...args: string[]) => {
      execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
    };
    try {
      git('clone', '-q', '--branch', 'main', remote, '.');
      git('config', 'user.name', 'Someone outside');
      git('config', 'user.email', 'outside@example.invalid');
      change(dir);
      git('add', '-A');
      git('commit', '-q', '-m', message);
      git('push', '-q', 'origin', 'main');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }).toPass({ timeout: 20_000 });
}

export const pdfFile = (
  title: string,
  pages = 3,
  marks: readonly (readonly FixtureMark[])[] = [],
) => ({
  name: `${title}.pdf`,
  mimeType: 'application/pdf',
  buffer: Buffer.from(
    makePdf(
      Array.from({ length: pages }, (_, i) => `${title} page ${String(i + 1)}`),
      [595, 842],
      marks,
    ),
  ),
});

export const toneFile = (name: string, seconds = 8) => ({
  name,
  mimeType: 'audio/wav',
  buffer: Buffer.from(makeToneWav({ frequencyHz: 196, seconds })),
});

export async function switchSaved(
  page: Page,
  name: 'learnKey' | 'scoreFocus' | 'sessionRounds',
  on: boolean,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/resume');
        const state = (await res.json()) as Record<string, { on: boolean } | null | undefined>;
        return state[name]?.on ?? false;
      },
      { timeout: 15_000, message: `waiting for the server to hold ${name} ${String(on)}` },
    )
    .toBe(on);
}

export async function settledBox(page: Page) {
  const canvas = page.getByTestId('playalong-canvas');
  if ((await page.getByTestId('notation-frame').count()) > 0)
    await expect(page.locator('[data-testid="notation-frame"] svg').first()).toBeVisible();
  let last = JSON.stringify(await canvas.boundingBox());
  await expect
    .poll(async () => {
      await page.waitForTimeout(300);
      const now = JSON.stringify(await canvas.boundingBox());
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return canvas.boundingBox();
}

export async function clickNote(page: Page, pitch: number): Promise<void> {
  await settledBox(page);
  const canvas = page.getByTestId('playalong-canvas');
  const blocks = (await canvas.getAttribute('data-blocks')) ?? '';
  const hit = blocks
    .split(' ')
    .map((b) => b.split(':').map(Number))
    .find(([p]) => p === pitch);
  if (!hit) throw new Error(`no block for ${String(pitch)} in "${blocks}"`);
  await canvas.click({ position: { x: hit[1] ?? 0, y: hit[2] ?? 0 } });
}

export async function pressedKeys(page: Page): Promise<Record<string, string>> {
  const attribute = (await page.getByTestId('playalong-canvas').getAttribute('data-pressed')) ?? '';
  return Object.fromEntries(
    attribute
      .split(' ')
      .filter(Boolean)
      .map((pair) => pair.split(':')),
  ) as Record<string, string>;
}

export interface StoredMetronome {
  bpm: number;
  beatsPerBar: number;
  subdivision: number;
  accentFirstBeat: boolean;
  trainer: { enabled: boolean; stepBpm: number; everyBars: number; maxBpm: number };
  sound: string;
  groove: string;
  gap: { enabled: boolean; play: number; mute: number };
}

export async function storedMetronome(page: Page): Promise<StoredMetronome | null> {
  const response = await page.request.get('/api/settings');
  const file = (await response.json()) as { metronome?: StoredMetronome } | null;
  return file?.metronome ?? null;
}

export async function putMetronome(page: Page, settings: StoredMetronome): Promise<void> {
  const saved = await page.request.put('/api/settings/metronome', {
    data: { settings, at: Date.now() },
  });
  expect(saved.status()).toBe(200);
}

export async function learnKeySaved(page: Page, on: boolean): Promise<void> {
  await switchSaved(page, 'learnKey', on);
}

export async function languageSaved(page: Page, code: 'en-GB' | 'zh-Hant-TW'): Promise<void> {
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/resume');
        const state = (await res.json()) as { language: { code: string } | null };
        return state.language?.code ?? 'en-GB';
      },
      { timeout: 15_000, message: `waiting for the server to hold ${code}` },
    )
    .toBe(code);
}

export async function backToEnglish(page: Page): Promise<void> {
  const reset = await page.request.put('/api/resume', {
    data: { language: { code: 'en-GB', at: Date.now() } },
  });
  expect(reset.status()).toBe(200);
  await languageSaved(page, 'en-GB');
}

export async function openLibrary(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.boot')).toHaveCount(0);
  const nav = page.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true });
  const docked = page.getByTestId('dock-head').getByRole('link', { name: strings.piece.library });
  const inHead = page.locator('.piece-head').getByRole('link', { name: strings.piece.library });
  const heading = page.getByRole('heading', { name: 'Your library' });
  await expect(async () => {
    if (await docked.isVisible()) await docked.click({ timeout: 2_000 });
    else if (await nav.isVisible()) await nav.click({ timeout: 2_000 });
    else await inHead.click({ timeout: 2_000 });
    await expect(heading).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

export async function onlyTheseInToday(page: Page, ids: readonly string[]): Promise<void> {
  await page.route('**/api/today', async (route) => {
    const response = await route.fetch();
    const facts = TodayFacts.parse(await response.json());
    const pieces = facts.pieces.filter((piece) => ids.includes(piece.id));
    await route.fulfill({ response, json: { ...facts, pieces } });
  });
}

export async function untilTodayIsRanked(page: Page, open: () => Promise<unknown>): Promise<void> {
  const ranked = page.waitForEvent('console', (message) =>
    message.text().startsWith('dewidebug practise today ranked'),
  );
  await Promise.all([ranked, open()]);
}

export async function createPiece(
  page: Page,
  title: string,
  opts: {
    tags?: string;
    pdf?: boolean;
    pages?: number;
    marks?: readonly (readonly FixtureMark[])[];
  } = {},
): Promise<string> {
  await openLibrary(page);
  await page.getByTestId('new-piece').click();
  const dialog = page.getByTestId('new-piece-dialog');
  await dialog.locator('input[name="title"]').fill(title);
  if (opts.tags) await dialog.locator('input[name="tags"]').fill(opts.tags);
  if (opts.pdf !== false)
    await dialog
      .locator('input[name="score"]')
      .setInputFiles(pdfFile(title, opts.pages, opts.marks));
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/piece\//);
  return new URL(page.url()).pathname.split('/').pop() ?? '';
}

export async function waitForGitHub(page: Page): Promise<void> {
  await expect(page.getByTestId('sync-pill')).toHaveAttribute('data-tone', 'github', {
    timeout: 15_000,
  });
}

export interface Voice {
  kind: 'osc' | 'noise';
  type: string;
  hz: number;
  at: number;
}

export const CLICK_PITCHES = [1760, 1175, 784];

export const clickTimes = (voices: readonly Voice[]): number[] =>
  voices
    .filter((v) => v.kind === 'osc' && v.type === 'triangle' && CLICK_PITCHES.includes(v.hz))
    .map((v) => v.at)
    .sort((a, b) => a - b);

export const gaps = (times: readonly number[]): number[] =>
  times.slice(1).map((t, i) => t - (times[i] ?? t));

export async function watchVoices(page: Page): Promise<() => Promise<Voice[]>> {
  await page.addInitScript(() => {
    const started: Voice[] = [];
    (window as unknown as { voices: Voice[] }).voices = started;
    const osc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, when?: number) {
      started.push({
        kind: 'osc',
        type: this.type,
        hz: Math.round(this.frequency.value),
        at: when ?? 0,
      });
      osc.call(this, when);
    };
    const noise = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when?: number) {
      started.push({ kind: 'noise', type: 'noise', hz: 0, at: when ?? 0 });
      noise.call(this, when);
    };
  });
  return () => page.evaluate(() => (window as unknown as { voices: Voice[] }).voices.slice());
}

export async function barYs(page: Page): Promise<Map<number, number>> {
  const raw = (await page.getByTestId('playalong-canvas').getAttribute('data-bars')) ?? '';
  return new Map(
    raw
      .split(' ')
      .filter(Boolean)
      .map((b) => b.split(':').map(Number) as [number, number]),
  );
}

export async function clickBar(page: Page, index: number): Promise<void> {
  const strip = page.getByTestId('playalong-bars');
  const cell = Number(await strip.getAttribute('data-cell-width'));
  await strip.click({ position: { x: cell * (index + 0.5), y: 10 } });
  await expect(page.getByTestId('playalong-position')).toContainText(
    `📍 Bar ${String(index + 1)} ·`,
  );
}

export interface CountInLog {
  at: number;
  beats: number;
  seconds: number;
}

export function watchCountIns(page: Page): CountInLog[] {
  const seen: CountInLog[] = [];
  page.on('console', (msg) => {
    if (!msg.text().startsWith('dewidebug play-along count-in clicks')) return;
    void msg
      .args()[1]
      ?.jsonValue()
      .then((v: { at: string; beats: number; seconds: string }) => {
        seen.push({ at: Number(v.at), beats: v.beats, seconds: Number(v.seconds) });
      });
  });
  return seen;
}

export interface GapLog {
  state: 'silent' | 'sounding';
  bar: number;
}

export function watchGapLogs(page: Page): GapLog[] {
  const seen: GapLog[] = [];
  page.on('console', (msg) => {
    const state = /^dewidebug gap click (silent|sounding) from bar/.exec(msg.text())?.[1];
    if (state !== 'silent' && state !== 'sounding') return;
    void msg
      .args()[1]
      ?.jsonValue()
      .then((v: { bar: number }) => {
        seen.push({ state, bar: v.bar });
      });
  });
  return seen;
}

export interface ClockSample {
  clock: number;
  position: number;
}

export async function sampleClock(
  page: Page,
  until: (samples: ClockSample[]) => boolean,
  limitMs = 15_000,
): Promise<ClockSample[]> {
  const samples: ClockSample[] = [];
  const started = Date.now();
  while (!until(samples) && Date.now() - started < limitMs) {
    samples.push(
      ...(await page.evaluate(async () => {
        const canvas = document.querySelector<HTMLElement>('[data-testid="playalong-canvas"]');
        const out: { clock: number; position: number }[] = [];
        for (let i = 0; i < 10; i++) {
          out.push({
            clock: Number(canvas?.dataset['clock'] ?? 'NaN'),
            position: Number(canvas?.dataset['position'] ?? 'NaN'),
          });
          await new Promise((r) => setTimeout(r, 30));
        }
        return out;
      })),
    );
  }
  return samples;
}

export const COUNT_IN_WAIT = 20_000;

export async function recordBriefly(page: Page): Promise<void> {
  const group = page.getByTestId('recording-controls');
  await page.getByTestId('recording-start').click();
  await expect(group).toHaveAttribute('data-phase', 'counting');
  await expect(group).toHaveAttribute('data-phase', 'recording', { timeout: COUNT_IN_WAIT });
  await expect(page.getByTestId('recording-elapsed')).toContainText(/Recording 0:0[2-9]/);
  await page.getByTestId('recording-stop').click();
  await expect(page.getByTestId('recording-controls')).toHaveAttribute('data-phase', 'idle');
}
