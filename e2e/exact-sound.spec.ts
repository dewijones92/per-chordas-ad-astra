import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

interface Sameness {
  correlation: number;
  loudnessDb: number;
  offsetMs: number;
}

interface MeasuringPage {
  measureExactSound: (performanceUrl: string, referenceUrl: string) => Promise<Sameness[]>;
}

const root = join(import.meta.dirname, '..');
const bundle = join(root, 'e2e', '.tmp', 'exact-sound-page.js');
const LEAST_CORRELATION = 0.99;
const MOST_DB_APART = 0.5;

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
  const sides = await page.evaluate(() =>
    (globalThis as unknown as MeasuringPage).measureExactSound(
      '/exact-sound/invented.performance.json',
      '/exact-sound/invented-reference.flac',
    ),
  );
  console.info('dewidebug exact sound, left and right', sides);
  expect(sides).toHaveLength(2);
  for (const { correlation, loudnessDb } of sides) {
    expect(correlation).toBeGreaterThanOrEqual(LEAST_CORRELATION);
    expect(Math.abs(loudnessDb)).toBeLessThanOrEqual(MOST_DB_APART);
  }
});
