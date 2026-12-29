import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

interface Sameness {
  correlation: number;
  loudnessDb: number;
  offsetMs: number;
}

interface MeasuringPage {
  measureExactSound: (
    performanceUrl: string,
    referenceUrl: string,
  ) => Promise<{ sides: Sameness[]; musicSeconds: number; renderSeconds: number }>;
  measureCeiling: () => Promise<{ mostChangedBelow: number; loudest: number }>;
  measureBigChord: () => Promise<{ exact: number; score: number }>;
}

const root = join(import.meta.dirname, '..');
const bundle = join(root, 'e2e', '.tmp', 'exact-sound-page.js');
const LEAST_CORRELATION = 0.99;
const MOST_DB_APART = 0.5;
const ROUNDING = 1e-5;

test.beforeAll(() => {
  const entry = join(root, 'apps', 'web', 'test', 'support', 'exact-sound-page.ts');
  execFileSync(
    'pnpm',
    [
      '--filter',
      '@pcaa/server',
      'exec',
      'esbuild',
      entry,
      '--bundle',
      '--format=iife',
      '--define:import.meta.env={"BASE_URL":"/"}',
      `--outfile=${bundle}`,
    ],
    { cwd: root, stdio: 'inherit' },
  );
});

test('the app plays a performance file with the very sound of the recording it was made for', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.route('**/exact-sound/*', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    return route.fulfill({ path: join(root, 'packages', 'fixtures', 'audio', name) });
  });
  await page.goto('/');
  await page.addScriptTag({ path: bundle });
  const { sides, musicSeconds, renderSeconds } = await page.evaluate(() =>
    (globalThis as unknown as MeasuringPage).measureExactSound(
      '/exact-sound/invented.performance.json',
      '/exact-sound/invented-reference.flac',
    ),
  );
  console.info('dewidebug exact sound, left and right', sides);
  console.info('dewidebug exact sound, what the graph costs', {
    musicSeconds,
    renderSeconds,
    shareOfOneCore: renderSeconds / musicSeconds,
  });
  expect(sides).toHaveLength(2);
  for (const { correlation, loudnessDb } of sides) {
    expect(correlation).toBeGreaterThanOrEqual(LEAST_CORRELATION);
    expect(Math.abs(loudnessDb)).toBeLessThanOrEqual(MOST_DB_APART);
  }
});

test('the ceiling at the end of the sound changes nothing below 0.95, adds no delay and never lets the sound clip', async ({
  page,
}) => {
  await page.goto('/');
  await page.addScriptTag({ path: bundle });
  const { mostChangedBelow, loudest } = await page.evaluate(() =>
    (globalThis as unknown as MeasuringPage).measureCeiling(),
  );
  console.info('dewidebug ceiling', { mostChangedBelow, loudest });
  expect(mostChangedBelow).toBeLessThan(ROUNDING);
  expect(loudest).toBeGreaterThan(0.99);
  expect(loudest).toBeLessThanOrEqual(1);
});

test('a far too loud chord reaches the ceiling and never clips, from a performance file and straight from the score', async ({
  page,
}) => {
  await page.goto('/');
  await page.addScriptTag({ path: bundle });
  const loudest = await page.evaluate(() =>
    (globalThis as unknown as MeasuringPage).measureBigChord(),
  );
  console.info('dewidebug the loudest of a far too loud chord', loudest);
  for (const level of [loudest.exact, loudest.score]) {
    expect(level).toBeGreaterThan(0.95);
    expect(level).toBeLessThanOrEqual(1);
  }
});
