import { expect, test, type Page } from '@playwright/test';
import {
  CLICK_PITCHES,
  clickTimes,
  createPiece,
  eventuallyInRemote,
  gaps,
  toneFile,
  watchVoices,
} from './support/helpers.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const COUNT_IN_WAIT = 20_000;

async function metronomeOf(page: Page): Promise<{ bpm: number; beatsPerBar: number }> {
  const response = await page.request.get('/api/settings');
  const file = (await response.json()) as {
    metronome?: { bpm: number; beatsPerBar: number };
  } | null;
  return { bpm: file?.metronome?.bpm ?? 80, beatsPerBar: file?.metronome?.beatsPerBar ?? 4 };
}

function watchTrackUploads(page: Page): string[] {
  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/tracks')) {
      uploads.push(request.url());
    }
  });
  return uploads;
}

const source = (page: Page) =>
  page.getByTestId('looper-audio').evaluate((a: HTMLAudioElement) => a.currentSrc);

const currentTime = (page: Page) =>
  page.getByTestId('looper-audio').evaluate((a: HTMLAudioElement) => a.currentTime);

const duration = (page: Page) =>
  page
    .getByTestId('looper-audio')
    .evaluate((a: HTMLAudioElement) => (Number.isFinite(a.duration) ? a.duration : 0));

async function recordBriefly(page: Page): Promise<void> {
  const group = page.getByTestId('recording-controls');
  await page.getByTestId('recording-start').click();
  await expect(group).toHaveAttribute('data-phase', 'counting');
  await expect(group).toHaveAttribute('data-phase', 'recording', { timeout: COUNT_IN_WAIT });
  await expect(page.getByTestId('recording-elapsed')).toContainText(/Recording 0:0[2-9]/);
  await page.getByTestId('recording-stop').click();
  await expect(page.getByTestId('recording-controls')).toHaveAttribute('data-phase', 'idle');
}

async function dragLoop(page: Page, from: number, to: number): Promise<void> {
  await expect(page.getByTestId('looper-time')).not.toContainText('/ 0:00.0');
  const wave = await page.getByTestId('waveform').boundingBox();
  if (!wave) throw new Error('no waveform');
  await page.mouse.move(wave.x + wave.width * from, wave.y + wave.height / 2);
  await page.mouse.down();
  await page.mouse.move(wave.x + wave.width * to, wave.y + wave.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('Record myself: the recording plays back slowed and looped, is uploaded only when kept, and then is an ordinary track', async ({
  page,
}) => {
  const uploads = watchTrackUploads(page);
  const id = await createPiece(page, 'Record Me', { pdf: false });
  await expect(page.getByText(strings.looper.empty)).toBeVisible();
  const start = page.getByTestId('recording-start');
  await expect(start).toHaveText(strings.recording.record);
  await expect(start).toHaveAttribute('title', tips.recording.record);

  await recordBriefly(page);
  await expect(page.getByTestId('recording-yours')).toContainText(/Your recording · 0:0[1-9]/);
  await expect(page.getByTestId('recording-yours')).toHaveAttribute('title', tips.recording.yours);

  const audio = page.getByTestId('looper-audio');
  await expect.poll(() => source(page)).toMatch(/^blob:/);
  await expect.poll(() => duration(page)).toBeGreaterThan(1.5);
  await expect(page.locator('.waveform canvas')).toBeVisible();

  await page.getByTestId('looper-rate').selectOption('0.75');
  expect(await audio.evaluate((a: HTMLAudioElement) => [a.playbackRate, a.preservesPitch])).toEqual(
    [0.75, true],
  );
  await page.getByTestId('looper-play').click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.3);
  await page.getByTestId('looper-play').click();

  await dragLoop(page, 0.25, 0.75);
  await expect(page.getByTestId('looper-loop')).toContainText('→');
  const save = page.getByTestId('looper-save');
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute('title', tips.recording.loopsNeedTrack);
  expect(uploads).toHaveLength(0);

  const wave = await page.getByTestId('waveform').boundingBox();
  if (!wave) throw new Error('no waveform');
  await page.mouse.click(wave.x + wave.width * 0.6, wave.y + wave.height / 2);
  const takeAt = await currentTime(page);
  expect(takeAt).toBeGreaterThan(0.8);
  const takeLoop = (await page.getByTestId('looper-loop').textContent()) ?? '';

  await page.getByTestId('recording-keep').click();
  await expect(page.getByTestId('recording-saved')).toContainText('My recording');
  expect(uploads).toHaveLength(1);
  await expect.poll(() => source(page)).toContain(`/api/pieces/${id}/files/my-recording-`);
  const file = new URL(await source(page)).pathname.split('/').pop() ?? '';
  expect(file).toMatch(/^my-recording-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}\.wav$/);
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
  await expect(page.getByTestId('looper-source')).toHaveCount(0);

  await expect(page.getByTestId('looper-loop')).toHaveText(takeLoop);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(takeAt - 0.5);
  await expect(page.locator('.saved-loops li')).toHaveCount(1);
  const loops = JSON.parse(
    await eventuallyInRemote(`pieces/${id}/loops.json`, (t) => t.includes(file)),
  ) as { tracks: Record<string, { name: string; rate: number }[]> };
  expect(loops.tracks[file]).toHaveLength(1);
  expect(loops.tracks[file]?.[0]).toMatchObject({ name: 'Loop 1', rate: 0.75 });

  await page.getByTestId('looper-play').click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.3);
  await page.getByTestId('looper-play').click();

  const wav = await eventuallyInRemote(`pieces/${id}/tracks/${file}`, (t) => t.startsWith('RIFF'));
  expect(wav.slice(8, 12)).toBe('WAVE');
});

test('Record myself: a new recording replaces an unkept one, Discard and leaving the piece throw it away', async ({
  page,
}) => {
  const uploads = watchTrackUploads(page);
  await createPiece(page, 'Record Twice', { pdf: false });

  await recordBriefly(page);
  await expect.poll(() => source(page)).toMatch(/^blob:/);
  const first = await source(page);

  await recordBriefly(page);
  await expect.poll(() => source(page)).not.toBe(first);
  await expect(page.getByTestId('recording-yours')).toHaveCount(1);

  await page.getByTestId('recording-discard').click();
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
  await expect(page.getByTestId('looper-audio')).toHaveCount(0);
  await expect(page.getByText(strings.looper.empty)).toBeVisible();

  await recordBriefly(page);
  await expect(page.getByTestId('recording-ready')).toBeVisible();
  await page.locator('.nav').getByRole('link', { name: strings.nav.library, exact: true }).click();
  await expect(page.getByTestId('new-piece')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('recording-start')).toBeVisible();
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
  expect(uploads).toHaveLength(0);
});

test('Record myself: next to a backing track the recording is another source, and the track keeps its loop', async ({
  page,
}) => {
  await createPiece(page, 'Record Over Track', { pdf: false });
  await page.getByTestId('upload-track').setInputFiles(toneFile('Backing.wav'));
  await expect(page.getByTestId('looper-audio')).toHaveCount(1);
  await dragLoop(page, 0.25, 0.5);
  await expect(page.getByTestId('looper-loop')).toContainText('0:02.0 → 0:04.0');

  await recordBriefly(page);
  await expect.poll(() => source(page)).toMatch(/^blob:/);
  await expect(page.getByTestId('looper-source').locator('option')).toHaveCount(2);
  await expect(page.getByTestId('looper-loop')).toHaveCount(0);

  await page.getByTestId('looper-source').selectOption({ index: 0 });
  await expect.poll(() => source(page)).not.toMatch(/^blob:/);
  await expect(page.getByTestId('looper-loop')).toContainText('0:02.0 → 0:04.0');

  await page.getByTestId('looper-source').selectOption({ index: 1 });
  await expect.poll(() => source(page)).toMatch(/^blob:/);
});

test('Record myself: one bar of clicks at the metronome’s tempo comes first, the button shows the count, the take then records, and nothing clicks during it', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  const metronome = await metronomeOf(page);
  const beats = Math.max(2, metronome.beatsPerBar);
  await createPiece(page, 'Record Count In', { pdf: false });
  const group = page.getByTestId('recording-controls');
  const start = page.getByTestId('recording-start');

  await start.click();
  await expect(group).toHaveAttribute('data-phase', 'counting');
  await expect(start).toHaveText(/^🥁 \d+…$/);
  await expect(start).toHaveAttribute('title', tips.recording.cancelCount);
  await expect(page.getByTestId('recording-elapsed')).toHaveCount(0);

  await expect(group).toHaveAttribute('data-phase', 'recording', { timeout: COUNT_IN_WAIT });
  const heard = (await voices())
    .filter((v) => v.type === 'triangle' && CLICK_PITCHES.includes(v.hz))
    .sort((a, b) => a.at - b.at);
  expect(heard.map((v) => v.hz)).toEqual([1760, ...Array<number>(beats - 1).fill(1175)]);
  for (const gap of gaps(clickTimes(heard))) expect(gap).toBeCloseTo(60 / metronome.bpm, 1);

  await expect(page.getByTestId('recording-elapsed')).toContainText(/Recording 0:0[1-9]/);
  expect(clickTimes(await voices())).toHaveLength(beats);
  await page.getByTestId('recording-stop').click();
  await expect(group).toHaveAttribute('data-phase', 'idle');
  await expect(page.getByTestId('recording-yours')).toContainText(/Your recording · 0:0[1-9]/);
  await expect.poll(() => duration(page)).toBeGreaterThan(0.5);
  expect(clickTimes(await voices())).toHaveLength(beats);
});

test('Record myself: Stop during the count-in cancels it, and nothing is recorded or uploaded', async ({
  page,
}) => {
  const uploads = watchTrackUploads(page);
  const metronome = await metronomeOf(page);
  await createPiece(page, 'Record Cancelled', { pdf: false });
  const group = page.getByTestId('recording-controls');
  const start = page.getByTestId('recording-start');

  await start.click();
  await expect(group).toHaveAttribute('data-phase', 'counting');
  await start.click();
  await expect(group).toHaveAttribute('data-phase', 'idle');
  await expect(start).toHaveText(strings.recording.record);

  const countInMs = Math.max(2, metronome.beatsPerBar) * (60_000 / metronome.bpm);
  await page.waitForTimeout(countInMs + 1_500);
  await expect(group).toHaveAttribute('data-phase', 'idle');
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
  await expect(page.getByTestId('recording-error')).toHaveCount(0);
  await expect(page.getByTestId('looper-audio')).toHaveCount(0);
  expect(uploads).toHaveLength(0);
});

test('Record myself: a refused microphone says why with a ❌ and nothing is recorded', async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await createPiece(page, 'Record Refused', { pdf: false });
  await page.getByTestId('recording-start').click();
  await expect(page.getByTestId('recording-error')).toHaveText(
    strings.tuner.micUnavailable('Permission denied'),
  );
  await expect(page.getByTestId('recording-start')).toBeEnabled();
  await expect(page.getByTestId('recording-ready')).toHaveCount(0);
});
