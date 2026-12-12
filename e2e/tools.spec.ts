import { expect, test } from '@playwright/test';
import {
  CLICK_PITCHES,
  clickTimes,
  eventuallyInRemote,
  gaps,
  remoteLog,
  watchVoices,
} from './support/helpers.ts';
import { strings } from '../apps/web/src/strings.ts';

test('the metronome ticks and can be stopped', async ({ page }) => {
  await page.goto('/tools');
  const bpm = page.getByTestId('metronome-bpm').locator('.bpm-number');
  await page.waitForLoadState('networkidle');
  const before = Number(await bpm.textContent());
  await page.getByRole('button', { name: 'Faster' }).click();
  await expect(bpm).toHaveText(String(before + 1));
  await page.getByTestId('metronome-toggle').click();
  await expect
    .poll(
      async () => Number(await page.getByTestId('metronome-beats').getAttribute('data-played')),
      { timeout: 5000 },
    )
    .toBeGreaterThan(2);
  await expect(page.locator('.mini-metro')).toBeVisible();
  await page.getByTestId('metronome-toggle').click();
  await expect(page.locator('.mini-metro')).toHaveCount(0);
});

test('the metronome can play a drum beat instead of the click, in a groove that sets the beats, and remembers it', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  await page.goto('/tools');
  await page.waitForLoadState('networkidle');
  const sound = page.getByTestId('metronome-sound');
  const groove = page.getByTestId('metronome-groove');
  const beats = page.locator('[data-testid="metronome-beats"] .beat');
  const played = async () =>
    Number(await page.getByTestId('metronome-beats').getAttribute('data-played'));

  await expect(sound.locator('[data-choice="click"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(groove).toHaveCount(0);
  await page.locator('.tempo-slider').fill('240');
  await sound.locator('[data-choice="drums"]').click();
  await expect(sound.locator('[data-choice="drums"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(groove).toHaveValue('rock');
  await expect(beats).toHaveCount(4);

  await groove.selectOption({ label: strings.metronome.grooves.waltz });
  await expect(groove).toHaveValue('waltz');
  await expect(beats).toHaveCount(3);

  const before = (await voices()).length;
  await page.getByTestId('metronome-toggle').click();
  await expect.poll(played, { timeout: 8000 }).toBeGreaterThan(8);
  await page.getByTestId('metronome-toggle').click();
  const heard = (await voices()).slice(before);
  const kicks = heard.filter((v) => v.kind === 'osc' && v.type === 'sine');
  const snares = heard.filter((v) => v.kind === 'osc' && v.type === 'triangle');
  expect(kicks.length).toBeGreaterThanOrEqual(2);
  expect(Math.abs(snares.length - 2 * kicks.length)).toBeLessThanOrEqual(2);
  expect(heard.filter((v) => v.kind === 'noise').length).toBeGreaterThan(snares.length);
  expect(heard.filter((v) => v.type === 'triangle' && CLICK_PITCHES.includes(v.hz))).toHaveLength(
    0,
  );

  const json = await eventuallyInRemote(
    'settings.json',
    (t) => t.includes('"sound": "drums"') && t.includes('"groove": "waltz"'),
  );
  expect(JSON.parse(json)).toMatchObject({
    metronome: { sound: 'drums', groove: 'waltz', beatsPerBar: 3, bpm: 240 },
  });

  await page.reload();
  await expect(sound.locator('[data-choice="drums"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(groove).toHaveValue('waltz');
  await expect(beats).toHaveCount(3);

  await groove.selectOption({ label: strings.metronome.grooves.rock });
  await expect(beats).toHaveCount(4);
  await sound.locator('[data-choice="click"]').click();
  await expect(groove).toHaveCount(0);
  await page.locator('.tempo-slider').fill('80');
  await eventuallyInRemote(
    'settings.json',
    (t) => t.includes('"sound": "click"') && t.includes('"bpm": 80'),
  );
  expect(remoteLog().join('\n')).toMatch(/Metronome: .*sound drums → click/);
});

test('the gap click goes quiet for the bars you choose while the beats keep moving, and is remembered', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  await page.goto('/tools');
  await page.waitForLoadState('networkidle');
  const startBpm =
    (await page.getByTestId('metronome-bpm').locator('.bpm-number').textContent()) ?? '80';
  const enabled = page.getByTestId('metronome-gap-enabled');
  const play = page.getByTestId('metronome-gap-play');
  const mute = page.getByTestId('metronome-gap-mute');
  const now = page.getByTestId('metronome-gap-now');
  const beatsPerBar = await page.locator('[data-testid="metronome-beats"] .beat').count();
  const heardClicks = async () => clickTimes(await voices());
  const gapInRemote = (want: { enabled: boolean; play: number; mute: number }) =>
    eventuallyInRemote('settings.json', (text) => {
      try {
        const gap = (JSON.parse(text) as { metronome?: { gap?: typeof want } }).metronome?.gap;
        return gap?.enabled === want.enabled && gap.play === want.play && gap.mute === want.mute;
      } catch {
        return false;
      }
    });

  await expect(enabled).not.toBeChecked();
  await expect(now).toHaveCount(0);
  await page.locator('.tempo-slider').fill('240');
  await enabled.check();
  await expect(play).toHaveValue('2');
  await expect(mute).toHaveValue('2');
  await play.fill('1');
  await mute.fill('2');

  await page.getByTestId('metronome-toggle').click();
  await page.waitForFunction(
    (text) => document.querySelector('[data-testid="metronome-gap-now"]')?.textContent === text,
    strings.metronome.gapNow(1, 2),
  );
  await page.waitForFunction(
    (text) => document.querySelector('[data-testid="metronome-gap-now"]')?.textContent === text,
    strings.metronome.gapNow(2, 2),
  );
  await expect(now).toHaveClass(/metronome-gap-silent/);
  await expect
    .poll(async () => (await heardClicks()).length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2 * beatsPerBar);
  const played = Number(await page.getByTestId('metronome-beats').getAttribute('data-played'));
  await page.getByTestId('metronome-toggle').click();
  await expect(now).toHaveCount(0);

  const steps = gaps(await heardClicks());
  const beat = steps[0] ?? 0;
  expect(beat).toBeGreaterThan(0.1);
  expect(steps.slice(0, beatsPerBar - 1).every((s) => Math.abs(s - beat) < 0.02)).toBe(true);
  expect(steps[beatsPerBar - 1]).toBeCloseTo((2 * beatsPerBar + 1) * beat, 1);
  expect(played).toBeGreaterThan(2 * beatsPerBar + beatsPerBar);

  await gapInRemote({ enabled: true, play: 1, mute: 2 });
  expect(remoteLog().join('\n')).toMatch(/Metronome: .*gap\./);
  await page.reload();
  await expect(enabled).toBeChecked();
  await expect(play).toHaveValue('1');
  await expect(mute).toHaveValue('2');

  await play.fill('2');
  await enabled.uncheck();
  await page.locator('.tempo-slider').fill(startBpm.trim());
  await gapInRemote({ enabled: false, play: 2, mute: 2 });
  await eventuallyInRemote('settings.json', (t) => t.includes(`"bpm": ${startBpm.trim()}`));
});

test('the tuner hears an A2 from the microphone', async ({ page }) => {
  await page.goto('/tools');
  await page.getByTestId('tuner-toggle').click();
  const readout = page.getByTestId('tuner-readout');
  await expect(readout).toHaveAttribute('data-note', 'A2', { timeout: 15_000 });
  await expect
    .poll(async () => Math.abs(Number(await readout.getAttribute('data-cents'))), {
      timeout: 5_000,
    })
    .toBeLessThan(2);
  console.info('dewidebug tuner e2e reading', { hz: await readout.getAttribute('data-hz') });
  await page.getByTestId('tuner-toggle').click();
});

test('the tuner holds a string’s pitch as a drone: a tap presses it, another switches it, a second tap releases it, starting one stops the tuner listening, and leaving the page lets go', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  const logs: string[] = [];
  page.on('console', (message) => {
    logs.push(message.text());
  });
  await page.goto('/tools');
  await page.waitForLoadState('networkidle');
  const toggle = page.getByTestId('tuner-toggle');
  const string = (note: string) =>
    page.locator(`[data-testid="tuner-string"][data-note="${note}"]`);
  const heard = async (hz: number) =>
    (await voices()).filter((v) => v.kind === 'osc' && v.type === 'triangle' && v.hz === hz)
      .length;
  const released = () => logs.filter((line) => line.includes('dewidebug drone released')).length;

  await toggle.click();
  await expect(toggle).toHaveText(strings.tuner.stop);
  await expect(string('E2')).toHaveAttribute('aria-pressed', 'false');

  await string('E2').click();
  await expect(string('E2')).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveText(strings.tuner.start);
  await expect.poll(() => heard(82)).toBe(1);

  await string('A2').click();
  await expect(string('A2')).toHaveAttribute('aria-pressed', 'true');
  await expect(string('E2')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => heard(110)).toBe(1);
  await expect(toggle).toHaveText(strings.tuner.start);

  await string('A2').click();
  await expect(string('A2')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(released).toBeGreaterThanOrEqual(2);
  expect(await heard(110)).toBe(1);

  await page.getByTestId('tuner-a4').fill('432');
  await string('A2').click();
  await expect(string('A2')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => heard(108)).toBe(1);

  const before = released();
  await page.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true }).click();
  await expect(page.getByTestId('new-piece')).toBeVisible();
  await expect.poll(released).toBeGreaterThan(before);
});
