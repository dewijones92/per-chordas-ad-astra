import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clickBar, createPiece, watchVoices } from './support/helpers.ts';
import { fakeMidi, installFakeMidi, type FakeMidiOptions } from './support/fake-midi.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const waltzXml = () => ({
  name: 'Fixture Waltz.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
});

const aLineXml = () => ({
  name: 'Fixture A Line.musicxml',
  mimeType: 'application/xml',
  buffer: Buffer.from(
    makeMusicXml({
      title: 'Fixture A Line',
      tempo: 120,
      time: [3, 4],
      fifths: 0,
      parts: [{ name: 'Piano', staves: 2 }],
      measures: [
        {
          staves: [
            [
              { pitches: [69], dur: 'quarter' },
              { pitches: [71], dur: 'quarter' },
              { pitches: [72], dur: 'quarter' },
            ],
            [{ dur: 'half', dots: 1 }],
          ],
        },
        {
          staves: [
            [{ pitches: [74], dur: 'half', dots: 1 }],
            [{ pitches: [50], dur: 'half', dots: 1 }],
          ],
        },
      ],
    }),
  ),
});

const KB = 'kb1';
interface PageMidi {
  noteOn(id: string, pitch: number): boolean;
  noteOff(id: string, pitch: number): boolean;
}
const panel = (page: Page) => page.getByTestId('wait-panel');
const canvas = (page: Page) => page.getByTestId('playalong-canvas');
const number = async (locator: Locator, attribute: string) =>
  Number(await locator.getAttribute(attribute));
const pitchesOf = async (locator: Locator, attribute: string) =>
  ((await locator.getAttribute(attribute)) ?? '').split(' ').filter(Boolean).map(Number);

async function open(
  page: Page,
  title: string,
  midi: FakeMidiOptions = { mode: 'allowed', devices: [{ id: KB, name: 'Fake Piano' }] },
  collapse = true,
  music: () => ReturnType<typeof waltzXml> = waltzXml,
): Promise<void> {
  await installFakeMidi(page, midi);
  await createPiece(page, title, { pdf: false });
  await fakeMidi(page).forgetRequests();
  await page.getByTestId('upload-music').setInputFiles(music());
  await expect(canvas(page)).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  if (!collapse) return;
  await page.getByTestId('playalong-compact').click();
  await expect(canvas(page)).toBeInViewport();
}

async function turnOn(page: Page): Promise<void> {
  await page.getByTestId('playalong-wait').click();
  await expect(page.getByTestId('playalong-wait')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toBeVisible();
}

async function start(page: Page): Promise<void> {
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
}

async function startAfterCountIn(page: Page): Promise<void> {
  await page.getByTestId('playalong-countin').check();
  await start(page);
}

async function waitingAt(page: Page): Promise<number[]> {
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
  return pitchesOf(panel(page), 'data-expected');
}

async function playTarget(page: Page, play: (pitches: number[]) => Promise<void>): Promise<number> {
  const before = await number(panel(page), 'data-notes');
  const pitches = await waitingAt(page);
  expect(pitches.length).toBeGreaterThan(0);
  await play(pitches);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(before + pitches.length);
  return pitches.length;
}

async function playToTheEnd(
  page: Page,
  play: (pitches: number[]) => Promise<void>,
): Promise<number> {
  let total = 0;
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    if ((await panel(page).getAttribute('data-finished')) === 'true') return total;
    if ((await panel(page).getAttribute('data-waiting')) === 'true') {
      total += await playTarget(page, play);
    } else {
      await page.waitForTimeout(100);
    }
  }
  throw new Error('the piece never finished');
}

const midiChord = (page: Page) => async (pitches: number[]) => {
  const midi = fakeMidi(page);
  for (const p of pitches) await midi.noteOn(KB, p);
  for (const p of pitches) await midi.noteOff(KB, p);
};

async function playLoopTwice(
  page: Page,
  options: { margin: number; fromPass: number; timeoutMs: number; anyPitch?: number },
): Promise<void> {
  await page.evaluate(
    ({ id, targets, margin, fromPass, timeoutMs, anyPitch }) =>
      new Promise<void>((resolve, reject) => {
        const midi = (window as unknown as { __midi: PageMidi }).__midi;
        const el = document.querySelector('[data-testid="playalong-canvas"]');
        const deadline = performance.now() + timeoutMs;
        let last = 0;
        let next = 0;
        let passes = 0;
        const step = () => {
          const position = Number(el?.getAttribute('data-position') ?? '0');
          if (position + 0.5 < last) {
            passes += 1;
            next = 0;
          }
          last = position;
          const target = targets[next];
          if (passes >= fromPass && target && position >= target.at + margin) {
            const pitches = anyPitch === undefined ? target.pitches : [anyPitch];
            for (const pitch of pitches) midi.noteOn(id, pitch);
            for (const pitch of pitches) midi.noteOff(id, pitch);
            next += 1;
          }
          if (passes >= 1 && next >= targets.length) resolve();
          else if (performance.now() > deadline) reject(new Error('the loop never played twice'));
          else requestAnimationFrame(step);
        };
        step();
      }),
    {
      id: KB,
      ...options,
      targets: [
        { at: 0, pitches: [43, 71] },
        { at: 0.5, pitches: [59, 62, 67] },
        { at: 1, pitches: [59, 62] },
      ],
    },
  );
}

test('the notes stop at each note or chord until it is played on a MIDI keyboard, and a result follows', async ({
  page,
}) => {
  await open(page, 'Wait Etude');
  await turnOn(page);
  await expect(page.getByTestId('wait-midi')).toHaveText(
    strings.playAlong.wait.midiDevices('Fake Piano'),
  );
  await expect(page.getByTestId('wait-now')).toHaveText(strings.playAlong.wait.ready);
  const midi = fakeMidi(page);
  expect(await midi.requests()).toBe(1);

  await start(page);
  expect(await waitingAt(page)).toEqual([43, 71]);
  await expect(canvas(page)).toHaveAttribute('data-expected', '43 71');
  const stopped = await number(canvas(page), 'data-position');
  expect(stopped).toBe(0);
  await page.waitForTimeout(700);
  expect(await number(canvas(page), 'data-position')).toBe(stopped);
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');

  await midi.noteOn(KB, 43);
  await expect(panel(page)).toHaveAttribute('data-expected', '71');
  await expect(canvas(page)).toHaveAttribute('data-played', '43');
  await midi.noteOn(KB, 50);
  await expect(panel(page)).toHaveAttribute('data-wrong', '1');
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true');
  expect(await number(canvas(page), 'data-position')).toBe(stopped);
  await midi.noteOff(KB, 50);
  await midi.noteOn(KB, 71);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);
  await midi.noteOff(KB, 43);
  await midi.noteOff(KB, 71);

  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 5000 })
    .toBeGreaterThan(0.2);
  const answered = 2 + (await playToTheEnd(page, midiChord(page)));

  await expect(panel(page)).toHaveAttribute('data-finished', 'true');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  const result = page.getByTestId('wait-result');
  await expect(result).toHaveAttribute('data-finished', 'true');
  await expect(page.getByTestId('wait-result-right')).toHaveText(
    strings.playAlong.wait.rightFirstTime(answered - 2, answered),
  );
  await expect(page.getByTestId('wait-result-wrong')).toHaveText(
    strings.playAlong.wait.wrongNotes(1),
  );
  await expect(page.getByTestId('wait-result-waited')).toContainText('⏳ Waited');
  await expect(canvas(page)).toHaveAttribute('data-expected', '');
});

test('the keys you press sound once each, and the app does not play your notes for you', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  await open(page, 'Sounding Keys');
  await turnOn(page);
  await start(page);
  await waitingAt(page);
  await page.waitForTimeout(500);
  const before = (await voices()).length;
  const midi = fakeMidi(page);
  await midi.noteOn(KB, 43);
  await expect.poll(async () => (await voices()).length).toBe(before + 1);
  await midi.noteOn(KB, 71);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);
  await page.waitForTimeout(300);
  expect((await voices()).length).toBe(before + 2);
  expect(await number(canvas(page), 'data-position')).toBeLessThanOrEqual(0.5);
});

test('a wrong key is counted and does not move on, and a later right one does', async ({
  page,
}) => {
  await open(page, 'Wrong Notes');
  await turnOn(page);
  await start(page);
  const midi = fakeMidi(page);
  await waitingAt(page);
  for (const wrong of [60, 61, 62]) {
    await midi.noteOn(KB, wrong);
    await midi.noteOff(KB, wrong);
  }
  await expect(panel(page)).toHaveAttribute('data-wrong', '3');
  await expect(panel(page)).toHaveAttribute('data-expected', '43 71');
  await expect(panel(page)).toHaveAttribute('data-notes', '0');
  expect(await number(canvas(page), 'data-position')).toBe(0);
  const anyWait = strings.playAlong.wait
    .live(0, 0, 3, 999)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace('999', '\\d+');
  await expect(page.getByTestId('wait-live')).toHaveText(new RegExp(`^${anyWait}$`));
});

test('a chord can be played in any order, and keys held down still count', async ({ page }) => {
  await open(page, 'Chord Order');
  await turnOn(page);
  await start(page);
  const midi = fakeMidi(page);
  expect(await waitingAt(page)).toEqual([43, 71]);
  await midi.noteOn(KB, 71);
  await midi.noteOn(KB, 43);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);
  await midi.noteOff(KB, 71);
  await midi.noteOff(KB, 43);
  expect(await waitingAt(page)).toEqual([59, 62, 67]);
  await midi.noteOn(KB, 67);
  await page.waitForTimeout(500);
  await midi.noteOn(KB, 62);
  await midi.noteOn(KB, 59);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(5);
});

test('a keyboard plugged in while playing is picked up, and one unplugged is let go', async ({
  page,
}) => {
  await open(page, 'Hot Plug', { mode: 'allowed', devices: [] });
  await turnOn(page);
  await expect(page.getByTestId('wait-midi')).toHaveText(strings.playAlong.wait.midiNone);
  await start(page);
  await waitingAt(page);
  const midi = fakeMidi(page);
  expect(await midi.noteOn('late', 43)).toBe(false);
  await midi.plug('late', 'Late Piano');
  await expect(page.getByTestId('wait-midi')).toHaveText(
    strings.playAlong.wait.midiDevices('Late Piano'),
  );
  await playTarget(page, async (pitches) => {
    for (const p of pitches) await midi.noteOn('late', p);
  });
  await midi.unplug('late');
  await expect(page.getByTestId('wait-midi')).toHaveText(strings.playAlong.wait.midiNone);
  expect(await midi.noteOn('late', 43)).toBe(false);
});

test('when MIDI is refused it says so, and the on-screen keys still play', async ({ page }) => {
  await open(page, 'Denied Midi', { mode: 'denied' });
  await turnOn(page);
  await expect(page.getByTestId('wait-midi')).toHaveText(strings.playAlong.wait.midiDenied);
  await expect(panel(page)).toHaveAttribute('data-midi', 'denied');
  await start(page);
  await playTarget(page, (pitches) => clickKeys(page, pitches));
});

test('when the browser has no MIDI it says so, and the computer keys still play', async ({
  page,
}) => {
  await open(page, 'No Midi', { mode: 'unsupported' });
  await turnOn(page);
  await expect(page.getByTestId('wait-midi')).toHaveText(strings.playAlong.wait.midiUnsupported);
  await expect(panel(page)).toHaveAttribute('data-midi', 'unsupported');
  await start(page);
  await playTarget(page, async () => {
    await page.keyboard.press('KeyZ');
    await page.keyboard.press('KeyZ');
    await expect(panel(page)).toHaveAttribute('data-base', '36');
    await page.keyboard.down('KeyG');
    await page.keyboard.press('KeyX');
    await page.keyboard.press('KeyX');
    await expect(panel(page)).toHaveAttribute('data-base', '60');
    await page.keyboard.press('KeyJ');
    await page.keyboard.up('KeyG');
  });
});

async function clickKeys(page: Page, pitches: number[]): Promise<void> {
  const box = await canvas(page).boundingBox();
  if (!box) throw new Error('no canvas');
  const targets = new Map(
    ((await canvas(page).getAttribute('data-keys')) ?? '')
      .split(' ')
      .map((k) => k.split(':').map(Number))
      .map(([p, x, y]) => [p, { x: x ?? 0, y: y ?? 0 }] as const),
  );
  for (const pitch of pitches) {
    const at = targets.get(pitch);
    if (!at) throw new Error(`no on-screen key for ${String(pitch)}`);
    await page.mouse.click(box.x + at.x, box.y + at.y);
  }
}

test('clicking the on-screen keys plays them, shows them pressed, and advances', async ({
  page,
}) => {
  await open(page, 'Screen Keys');
  await turnOn(page);
  await start(page);
  expect(await waitingAt(page)).toEqual([43, 71]);

  const box = await canvas(page).boundingBox();
  if (!box) throw new Error('no canvas');
  const keys = ((await canvas(page).getAttribute('data-keys')) ?? '')
    .split(' ')
    .map((k) => k.split(':').map(Number));
  const at = (pitch: number) => {
    const found = keys.find(([p]) => p === pitch);
    if (!found) throw new Error(`no key ${String(pitch)}`);
    return { x: box.x + (found[1] ?? 0), y: box.y + (found[2] ?? 0) };
  };
  await page.mouse.move(at(43).x, at(43).y);
  await page.mouse.down();
  await expect(canvas(page)).toHaveAttribute('data-played', '43');
  await expect(panel(page)).toHaveAttribute('data-expected', '71');
  await page.mouse.up();
  await expect(canvas(page)).toHaveAttribute('data-played', '');
  await page.mouse.click(at(71).x, at(71).y);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);

  await playTarget(page, (pitches) => clickKeys(page, pitches));
  await playTarget(page, (pitches) => clickKeys(page, pitches));
});

test('the computer keyboard plays, moves octave with Z and X, and leaves Space, K and M alone', async ({
  page,
}) => {
  await open(page, 'Computer Keys');
  await turnOn(page);
  await expect(panel(page)).toHaveAttribute('data-base', '60');
  await start(page);
  expect(await waitingAt(page)).toEqual([43, 71]);

  await page.keyboard.down('KeyG');
  await expect(panel(page)).toHaveAttribute('data-played', '67');
  await page.keyboard.up('KeyG');
  await expect(panel(page)).toHaveAttribute('data-wrong', '1');

  await page.keyboard.press('KeyZ');
  await page.keyboard.press('KeyZ');
  await expect(panel(page)).toHaveAttribute('data-base', '36');
  await page.keyboard.down('KeyG');
  await expect(panel(page)).toHaveAttribute('data-expected', '71');
  await page.keyboard.press('KeyX');
  await page.keyboard.press('KeyX');
  await expect(panel(page)).toHaveAttribute('data-base', '60');
  await page.keyboard.press('KeyJ');
  await page.keyboard.up('KeyG');
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);

  await page.keyboard.press('KeyK');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toHaveAttribute('data-played', '');
});

test('while drawing, the drawing-tool letters pick tools and play no piano notes', async ({
  page,
}) => {
  await open(page, 'Draw Keys', undefined, false);
  await turnOn(page);
  await page.getByTestId('notation-draw').click();
  await expect(page.locator('.playalong [data-tool="pen"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const [key, tool] of [
    ['KeyH', 'highlighter'],
    ['KeyE', 'eraser'],
    ['KeyT', 'text'],
    ['KeyA', 'arrow'],
    ['KeyS', 'stamp'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(`.playalong [data-tool="${tool}"]`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel(page)).toHaveAttribute('data-played', '');
  }

  await page.getByTestId('notation-draw-done').click();
  await page.keyboard.down('KeyH');
  await expect(panel(page)).toHaveAttribute('data-played', '69');
  await page.keyboard.up('KeyH');
});

test('pausing shows how it went so far, and Start again begins afresh', async ({ page }) => {
  await open(page, 'Pause Result');
  await turnOn(page);
  await start(page);
  const midi = fakeMidi(page);
  await waitingAt(page);
  await midi.noteOn(KB, 61);
  await midi.noteOff(KB, 61);
  await playTarget(page, midiChord(page));
  await waitingAt(page);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  const result = page.getByTestId('wait-result');
  await expect(result).toHaveAttribute('data-finished', 'false');
  await expect(page.getByTestId('wait-result-right')).toHaveText(
    strings.playAlong.wait.rightFirstTime(0, 2),
  );
  await expect(page.getByTestId('wait-result-wrong')).toHaveText(
    strings.playAlong.wait.wrongNotes(1),
  );

  await page.keyboard.press('Space');
  await expect(result).toHaveCount(0);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true');
  await page.keyboard.press('Space');
  await page.getByTestId('wait-again').click();
  await expect(panel(page)).toHaveAttribute('data-notes', '0');
  await expect(panel(page)).toHaveAttribute('data-wrong', '0');
  await expect(result).toHaveCount(0);
  await expect(canvas(page)).toHaveAttribute('data-position', '0.000');
});

test('the count-in plays first, and a loop starts over at its start', async ({ page }) => {
  await open(page, 'Loop Wait', undefined, false);
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-countin').check();
  await turnOn(page);
  await start(page);
  await page.waitForTimeout(400);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'false');
  expect(await waitingAt(page)).toEqual([43, 71]);

  let notes = 0;
  for (let i = 0; i < 3; i++) notes += await playTarget(page, midiChord(page));
  expect(notes).toBe(7);
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 5000 })
    .toBeLessThan(0.1);
  expect(await waitingAt(page)).toEqual([43, 71]);
  expect(await number(canvas(page), 'data-position')).toBe(0);
  await playTarget(page, midiChord(page));
  await expect(panel(page)).toHaveAttribute('data-notes', '9');
  await expect(panel(page)).toHaveAttribute('data-finished', 'false');
});

test('only the notes you play are waited for: a muted hand is yours, a hidden hand is left to the app, and transposing moves the keys', async ({
  page,
}) => {
  await open(page, 'Whose Notes', undefined, false);
  await page.getByRole('button', { name: 'Mute Piano LH' }).click();
  await turnOn(page);
  await start(page);
  expect(await waitingAt(page)).toEqual([43]);
  await page.getByTestId('playalong-play').click();

  await page.getByRole('button', { name: 'Unmute Piano LH' }).click();
  await page.getByRole('button', { name: 'Hide Piano LH' }).click();
  await start(page);
  expect(await waitingAt(page)).toEqual([71]);
  await page.getByTestId('playalong-play').click();

  await page.getByRole('button', { name: 'Show Piano LH' }).click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await page.getByRole('button', { name: 'Transpose up a semitone' }).click();
  await start(page);
  expect(await waitingAt(page)).toEqual([45, 73]);
});

test('Wait for me is remembered, and switching it off lets the music run', async ({ page }) => {
  await open(page, 'Remember Wait');
  await turnOn(page);
  await page.reload();
  await expect(page.getByTestId('playalong-wait')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toBeVisible();
  await start(page);
  await waitingAt(page);
  await page.getByTestId('playalong-wait').click();
  await expect(panel(page)).toHaveCount(0);
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 5000 })
    .toBeGreaterThan(0.3);
});

test('in the Both view, the letter keys follow your last click: the PDF gets its drawing tools, the falling notes get the piano', async ({
  page,
}) => {
  await installFakeMidi(page, { mode: 'allowed', devices: [{ id: KB, name: 'Fake Piano' }] });
  await createPiece(page, 'Both Keys');
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  await expect(page.locator('[data-piece-view="split"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas(page)).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
  await turnOn(page);
  const keys = page.getByTestId('wait-computer-keys');

  await page.locator('.score-area [data-tool="select"]').click();
  await expect(keys).toHaveText(strings.playAlong.wait.keysOnScore);
  for (const [key, tool] of [
    ['KeyH', 'highlighter'],
    ['KeyE', 'eraser'],
    ['KeyA', 'arrow'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(page.locator(`.score-area [data-tool="${tool}"]`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel(page)).toHaveAttribute('data-played', '');
  }

  await canvas(page).click({ position: { x: 5, y: 5 } });
  await expect(keys).not.toHaveText(strings.playAlong.wait.keysOnScore);
  await page.keyboard.down('KeyH');
  await expect(panel(page)).toHaveAttribute('data-played', '69');
  await page.keyboard.up('KeyH');
  await expect(page.locator('.score-area [data-tool="arrow"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByTestId('annotation-layer-1').click({ position: { x: 20, y: 20 } });
  await expect(keys).toHaveText(strings.playAlong.wait.keysOnScore);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
  await expect(keys).not.toHaveText(strings.playAlong.wait.keysOnScore);
  await page.keyboard.down('KeyH');
  await expect.poll(() => pitchesOf(panel(page), 'data-played')).toContain(69);
  await page.keyboard.up('KeyH');
});

test('always-on MIDI lights up keys without Wait for me, shows sustain, mutes browser piano and filters devices', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  await open(page, 'Always On Midi', {
    mode: 'allowed',
    devices: [
      { id: KB, name: 'Digital Piano' },
      { id: 'kb2', name: 'USB Synth' },
    ],
  });
  await expect(page.getByTestId('midi-bar')).toBeVisible();
  await expect(page.getByTestId('midi-device-select')).toBeVisible();
  const midi = fakeMidi(page);

  await midi.noteOn(KB, 60);
  await expect(canvas(page)).toHaveAttribute('data-played', '60');
  await midi.cc(KB, 64, 127);
  await expect(page.getByTestId('midi-sustain')).toBeVisible();
  await expect(canvas(page)).toHaveAttribute('data-sustain', 'true');
  await midi.cc(KB, 64, 0);
  await expect(page.getByTestId('midi-sustain')).toHaveCount(0);
  await midi.noteOff(KB, 60);
  await expect(canvas(page)).toHaveAttribute('data-played', '');

  await page.getByTestId('midi-device-select').selectOption('kb2');
  expect(await midi.noteOn(KB, 62)).toBe(false);
  expect(await midi.noteOn('kb2', 64)).toBe(true);
  await expect(canvas(page)).toHaveAttribute('data-played', '64');
  await midi.noteOff('kb2', 64);

  const beforeMute = (await voices()).length;
  await page.getByTestId('midi-sound-toggle').click();
  await expect(page.getByTestId('midi-sound-toggle')).toHaveAttribute('aria-pressed', 'false');
  await midi.noteOn('kb2', 67);
  await expect(canvas(page)).toHaveAttribute('data-played', '67');
  await page.waitForTimeout(250);
  expect((await voices()).length).toBe(beforeMute);
  await midi.noteOff('kb2', 67);
});

test('Rhythm mode flows without stopping, grades hits and misses, and shows a result card', async ({
  page,
}) => {
  await open(page, 'Rhythm Mode');
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  const rhythm = page.getByTestId('rhythm-panel');
  await expect(rhythm).toBeVisible();

  await start(page);
  await page.evaluate(
    ({ id, pitches, at }) =>
      new Promise<void>((resolve) => {
        const midi = (window as unknown as { __midi: { noteOn(i: string, p: number): boolean } })
          .__midi;
        const el = document.querySelector('[data-testid="playalong-canvas"]');
        const step = () => {
          if (Number(el?.getAttribute('data-position') ?? '0') >= at) {
            for (const pitch of pitches) midi.noteOn(id, pitch);
            resolve();
          } else requestAnimationFrame(step);
        };
        step();
      }),
    { id: KB, pitches: [59, 62, 67], at: 0.47 },
  );
  const midi = fakeMidi(page);
  for (const pitch of [59, 62, 67]) await midi.noteOff(KB, pitch);

  await expect
    .poll(
      async () => (await number(rhythm, 'data-perfect')) + (await number(rhythm, 'data-good')),
      {
        timeout: 5000,
      },
    )
    .toBeGreaterThanOrEqual(2);
  await expect
    .poll(() => number(rhythm, 'data-best-streak'), { timeout: 5000 })
    .toBeGreaterThanOrEqual(2);
  await expect.poll(() => number(canvas(page), 'data-hits'), { timeout: 5000 }).toBeGreaterThan(0);

  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 5000 })
    .toBeGreaterThan(0.7);
  await expect.poll(() => number(rhythm, 'data-missed'), { timeout: 5000 }).toBeGreaterThan(0);

  await page.keyboard.press('Space');
  const result = page.getByTestId('rhythm-result');
  await expect(result).toBeVisible();
  await expect(page.getByTestId('rhythm-result-accuracy')).toContainText('% accuracy');
  await page.getByTestId('wait-again').click();
  await expect(rhythm).toHaveAttribute('data-notes', '0');
  await expect(rhythm).toHaveAttribute('data-missed', '0');
});

test('Rhythm mode in a loop grades the second pass like the first: nothing is missed or wrong when the loop starts over', async ({
  page,
}) => {
  await open(page, 'Rhythm Loop', undefined, false);
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  const rhythm = page.getByTestId('rhythm-panel');
  await expect(rhythm).toBeVisible();

  await startAfterCountIn(page);
  await playLoopTwice(page, { margin: 0.03, fromPass: 0, timeoutMs: 20_000 });

  await expect(rhythm).toHaveAttribute('data-missed', '0');
  await expect(rhythm).toHaveAttribute('data-wrong', '0');
  const hits = async () =>
    (await number(rhythm, 'data-perfect')) + (await number(rhythm, 'data-good'));
  await expect.poll(hits, { timeout: 5000 }).toBe(14);
  await expect(rhythm).toHaveAttribute('data-missed', '0');
  await expect(rhythm).toHaveAttribute('data-wrong', '0');
  await page.keyboard.press('Space');
});

test('the Rhythm result says whether you rush or drag, in real milliseconds, once eight notes were timed', async ({
  page,
}) => {
  await open(page, 'Rhythm Bias', undefined, false);
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rhythm-panel')).toBeVisible();

  await startAfterCountIn(page);
  await playLoopTwice(page, { margin: 0.05, fromPass: 0, timeoutMs: 20_000 });
  await page.keyboard.press('Space');

  await expect(page.getByTestId('rhythm-result')).toBeVisible();
  const bias = page.getByTestId('rhythm-result-bias');
  await expect(bias).toBeVisible();
  const ms = await number(bias, 'data-bias-ms');
  expect(ms % 5).toBe(0);
  expect(ms).toBeGreaterThanOrEqual(50);
  expect(ms).toBeLessThanOrEqual(200);
  await expect(bias).toHaveText(strings.playAlong.rhythmBar.drag(ms));
  await expect(bias).toHaveAttribute('title', tips.playAlong.bias);
  await expect(page.getByTestId('rhythm-result-hand-bias')).toHaveCount(0);

  await page.getByTestId('wait-again').click();
  await expect(page.getByTestId('rhythm-result-bias')).toHaveCount(0);
});

test('the clean-pass gate holds the speed and the best speed after a pass nobody played, and lets both rise after a clean one', async ({
  page,
}) => {
  await open(page, 'Clean Gate', undefined, false);
  const gate = page.getByTestId('playalong-clean');
  const verdict = page.getByTestId('playalong-clean-verdict');
  const speed = page.getByTestId('playalong-speed');
  await expect(gate).toHaveCount(0);
  await page.getByTestId('playalong-ramp').check();
  await expect(gate).toBeDisabled();
  await expect(page.getByTestId('playalong-clean-accuracy')).toBeDisabled();
  await expect(page.getByTestId('playalong-clean-runs')).toBeDisabled();
  await expect(page.getByTestId('playalong-clean-miss').getByRole('button').first()).toBeDisabled();
  await page.getByTestId('playalong-ramp').uncheck();
  await expect(gate).toHaveCount(0);

  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);

  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  await expect(gate).toHaveCount(0);
  await page.getByTestId('playalong-ramp').check();
  await expect(gate).toBeEnabled();
  await gate.check();
  await expect(page.getByTestId('playalong-clean-accuracy')).toHaveValue('90');
  await expect(page.getByTestId('playalong-clean-runs')).toHaveValue('1');
  await expect(
    page
      .getByTestId('playalong-clean-miss')
      .getByRole('button', { name: strings.playAlong.cleanMiss.hold }),
  ).toHaveAttribute('aria-pressed', 'true');

  await start(page);
  await playLoopTwice(page, { margin: 0.03, fromPass: 1, timeoutMs: 30_000 });

  await expect(verdict).toHaveAttribute('data-verdict', 'hold');
  await expect(verdict).toHaveAttribute('data-accuracy', '0');
  await expect(verdict).toContainText(strings.playAlong.cleanNo(0, 50));
  await expect(speed).toHaveValue('50');
  await expect(page.getByTestId('hard-bit-best')).toContainText('best 0%');

  await expect(verdict).toHaveAttribute('data-verdict', 'advance', { timeout: 15_000 });
  await expect(verdict).toHaveAttribute('data-accuracy', '100');
  await expect(speed).toHaveValue('52.5', { timeout: 10_000 });
  await expect(page.getByTestId('hard-bit-best')).toContainText('best 50%');

  await page.getByTestId('playalong-play').click();
  await gate.uncheck();
  await page.getByTestId('playalong-ramp').uncheck();
});

test('with any key counting, a key that is not in the chord, pressed in time, is a hit and not a wrong key', async ({
  page,
}) => {
  await open(page, 'Rhythm Any Key');
  await expect(page.getByTestId('rhythm-anykey')).toHaveCount(0);
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  const rhythm = page.getByTestId('rhythm-panel');
  await expect(rhythm).toBeVisible();
  const anyKey = page.getByTestId('rhythm-anykey');
  await expect(anyKey).not.toBeChecked();
  await expect(anyKey).toHaveAttribute('title', tips.playAlong.anyKey);
  await anyKey.check();
  await expect(canvas(page)).toBeInViewport();

  await start(page);
  await page.evaluate(
    ({ id, pitches, at }) =>
      new Promise<void>((resolve) => {
        const midi = (window as unknown as { __midi: { noteOn(i: string, p: number): boolean } })
          .__midi;
        const el = document.querySelector('[data-testid="playalong-canvas"]');
        const step = () => {
          if (Number(el?.getAttribute('data-position') ?? '0') >= at) {
            for (const pitch of pitches) midi.noteOn(id, pitch);
            resolve();
          } else requestAnimationFrame(step);
        };
        step();
      }),
    { id: KB, pitches: [100], at: 0.47 },
  );
  await fakeMidi(page).noteOff(KB, 100);

  const hits = async () =>
    (await number(rhythm, 'data-perfect')) + (await number(rhythm, 'data-good'));
  await expect.poll(hits, { timeout: 5000 }).toBe(3);
  await expect(rhythm).toHaveAttribute('data-wrong', '0');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('rhythm-result')).toBeVisible();
  await expect(page.getByTestId('rhythm-result-timing-only')).toHaveText(
    strings.playAlong.rhythmBar.timingOnly,
  );
  await anyKey.uncheck();
  await expect(page.getByTestId('rhythm-result-timing-only')).toHaveCount(0);
});

test('a pass played on any key never raises the best speed of a hard bit, and one on the right keys does', async ({
  page,
}) => {
  await open(page, 'Any Key Best', undefined, false);
  const best = page.getByTestId('hard-bit-best');
  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(best).toContainText('best 0%');

  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('playalong-rhythm')).toHaveAttribute('aria-pressed', 'true');
  const rhythm = page.getByTestId('rhythm-panel');
  await expect(rhythm).toBeVisible();
  const anyKey = page.getByTestId('rhythm-anykey');
  await anyKey.check();

  await startAfterCountIn(page);
  await playLoopTwice(page, { margin: 0.03, fromPass: 0, timeoutMs: 30_000, anyPitch: 100 });
  const hits = async () =>
    (await number(rhythm, 'data-perfect')) + (await number(rhythm, 'data-good'));
  await expect.poll(hits, { timeout: 5000 }).toBe(14);
  await expect(rhythm).toHaveAttribute('data-wrong', '0');
  await expect(best).toContainText('best 0%');

  await anyKey.uncheck();
  await expect(best).toContainText('best 50%', { timeout: 20_000 });
  await page.getByTestId('playalong-play').click();
});

type TroubleOnServer = Record<
  string,
  { at: number; bars: Record<string, { heat: number; plays: number }> }
>;

async function troubleOnServer(page: Page, pieceId: string): Promise<TroubleOnServer> {
  const res = await page.request.get('/api/resume');
  const all = ((await res.json()) as { trouble?: TroubleOnServer }).trouble ?? {};
  return Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(`${pieceId}/`)));
}

test('bars you get wrong turn hot on the bar strip after two plays, the worst become a hard bit, and clearing wipes them', async ({
  page,
}) => {
  await open(page, 'Trouble Spots', undefined, false);
  await turnOn(page);
  const strip = page.getByTestId('playalong-bars');
  const midi = fakeMidi(page);
  await expect(strip).toHaveAttribute('data-hot', '');
  await expect(page.getByTestId('save-worst-bars')).toBeDisabled();
  await expect(page.getByTestId('save-worst-bars')).toHaveAttribute(
    'title',
    tips.playAlong.saveWorstEmpty,
  );
  await expect(page.getByTestId('clear-heat')).toBeDisabled();

  const missInBarTwo = async (wrongsSoFar: number) => {
    await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
    expect(await waitingAt(page)).not.toContain(61);
    await midi.noteOn(KB, 61);
    await midi.noteOff(KB, 61);
    await expect(panel(page)).toHaveAttribute('data-wrong', String(wrongsSoFar));
    await playTarget(page, midiChord(page));
    await clickBar(page, 0);
  };

  await clickBar(page, 1);
  await start(page);
  await missInBarTwo(1);
  await expect(strip).toHaveAttribute('data-hot', '');
  await clickBar(page, 1);
  await missInBarTwo(2);
  await expect(strip).toHaveAttribute('data-hot', '2:2');
  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');

  const cell = Number(await strip.getAttribute('data-cell-width'));
  await strip.hover({ position: { x: cell * 1.5, y: 10 } });
  await expect(strip).toHaveAttribute('title', tips.playAlong.heatCell(2, 2));
  await strip.hover({ position: { x: cell * 0.5, y: 10 } });
  await expect(strip).not.toHaveAttribute('title', /.+/);

  await expect
    .poll(
      async () =>
        Object.values(await troubleOnServer(page, 'trouble-spots')).map(
          (t) => t.bars['1']?.plays ?? 0,
        ),
      { timeout: 15_000, message: 'waiting for the server to hold bar 2 as played twice' },
    )
    .toContain(2);

  await page.getByTestId('playalong-heat').uncheck();
  await expect(strip).toHaveAttribute('data-hot', '');
  await page.getByTestId('playalong-heat').check();
  await expect(strip).toHaveAttribute('data-hot', '2:2');

  await expect(page.getByTestId('save-worst-bars')).toBeEnabled();
  const prompted = new Promise<string>((resolve) => {
    page.once('dialog', (dialog) => {
      resolve(dialog.defaultValue());
      void dialog.accept('Bar two trouble');
    });
  });
  await page.getByTestId('save-worst-bars').click();
  expect(await prompted).toBe(strings.playAlong.worstName(2, 2));
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(page.getByTestId('hard-bit').getByRole('button').first()).toHaveText(
    'Bar two trouble',
  );
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 2–2');

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('clear-heat').click();
  await expect(strip).toHaveAttribute('data-hot', '');
  await expect(page.getByTestId('clear-heat')).toBeDisabled();
  await expect(page.getByTestId('save-worst-bars')).toBeDisabled();
  await expect
    .poll(
      async () => {
        const saved = Object.values(await troubleOnServer(page, 'trouble-spots'));
        return saved.length > 0 && saved.every((t) => Object.keys(t.bars).length === 0);
      },
      { timeout: 15_000, message: 'waiting for the server to hold the cleared trouble spots' },
    )
    .toBe(true);
});

test('from memory hides your notes, their key outlines and the stave until you play them, and a wrong key shows them', async ({
  page,
}) => {
  await open(page, 'Memory Hidden');
  await turnOn(page);
  await expect(page.getByTestId('notation-svg')).toBeVisible({ timeout: 30_000 });
  const frame = page.getByTestId('notation-frame');
  const cover = page.getByTestId('notation-memory-cover');
  const before = await frame.boundingBox();
  await expect(canvas(page)).toHaveAttribute('data-concealed', '0');
  await expect(cover).toHaveCount(0);

  await page.getByTestId('wait-memory').check();
  await expect(cover).toBeVisible();
  await expect(cover).toHaveText(strings.playAlong.wait.memoryCover);
  const after = await frame.boundingBox();
  expect(after?.height).toBe(before?.height);

  await start(page);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
  await expect(panel(page)).toHaveAttribute('data-expected', '');
  await expect(canvas(page)).toHaveAttribute('data-expected', '');
  await expect(panel(page)).toHaveAttribute('data-revealed', 'false');
  const hidden = await number(canvas(page), 'data-concealed');
  expect(hidden).toBeGreaterThan(0);

  const midi = fakeMidi(page);
  await midi.noteOn(KB, 61);
  await midi.noteOff(KB, 61);
  await expect(panel(page)).toHaveAttribute('data-wrong', '1');
  await expect(panel(page)).toHaveAttribute('data-revealed', 'true');
  await expect(panel(page)).toHaveAttribute('data-expected', '43 71');
  await expect(canvas(page)).toHaveAttribute('data-expected', '43 71');
  await expect.poll(() => number(canvas(page), 'data-concealed')).toBeLessThan(hidden);
  await expect(cover).toBeVisible();

  await midiChord(page)([43, 71]);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
  await expect(panel(page)).toHaveAttribute('data-revealed', 'false');
  await expect(panel(page)).toHaveAttribute('data-expected', '');

  await page.getByTestId('playalong-play').click();
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('rhythm-panel')).toBeVisible();
  await expect(page.getByTestId('wait-memory')).toHaveCount(0);
  await expect(cover).toHaveCount(0);
  await expect(canvas(page)).toHaveAttribute('data-concealed', '0');
});

test('holding at a note for four seconds shows it, and it does not count as recalled', async ({
  page,
}) => {
  await open(page, 'Memory Waited');
  await turnOn(page);
  await page.getByTestId('wait-memory').check();
  await start(page);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
  await expect(panel(page)).toHaveAttribute('data-expected', '');
  await expect(panel(page)).toHaveAttribute('data-expected', '43 71', { timeout: 10_000 });
  await expect(panel(page)).toHaveAttribute('data-revealed', 'true');
  await expect(panel(page)).toHaveAttribute('data-wrong', '0');

  await midiChord(page)([43, 71]);
  await expect.poll(() => number(panel(page), 'data-notes')).toBe(2);
  await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 10_000 });
  await page.keyboard.press('Space');
  await expect(page.getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'false');
  const recalled = page.getByTestId('wait-result-recalled');
  await expect(recalled).toHaveAttribute('data-of', '1');
  await expect(recalled).toHaveAttribute('data-recalled', '0');
  await expect(recalled).toHaveText(strings.playAlong.wait.recalled(0, 1));
});

test('playing from memory to the end says how many targets you recalled', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, 'Memory Recall');
  await turnOn(page);
  const targets: number[][] = [];
  await start(page);
  await playToTheEnd(page, async (pitches) => {
    targets.push(pitches);
    await midiChord(page)(pitches);
  });
  await expect(panel(page)).toHaveAttribute('data-finished', 'true');
  expect(targets.length).toBeGreaterThan(3);

  await page.getByTestId('wait-memory').check();
  await start(page);
  const midi = fakeMidi(page);
  let played = 0;
  for (const [index, pitches] of targets.entries()) {
    await expect(panel(page)).toHaveAttribute('data-waiting', 'true', { timeout: 15_000 });
    await expect(panel(page)).toHaveAttribute('data-expected', '');
    if (index === 1) {
      await midi.noteOn(KB, 61);
      await midi.noteOff(KB, 61);
      await expect(panel(page)).toHaveAttribute('data-revealed', 'true');
    }
    await midiChord(page)(pitches);
    played += pitches.length;
    await expect(panel(page)).toHaveAttribute('data-notes', String(played));
  }

  await expect(panel(page)).toHaveAttribute('data-finished', 'true', { timeout: 15_000 });
  const recalled = page.getByTestId('wait-result-recalled');
  await expect(recalled).toHaveAttribute('data-of', String(targets.length));
  await expect(recalled).toHaveAttribute('data-recalled', String(targets.length - 1));
  await expect(recalled).toHaveText(
    strings.playAlong.wait.recalled(targets.length - 1, targets.length),
  );
  await expect(canvas(page)).toHaveAttribute('data-concealed', '0');
});

test('in the Both view, from memory says the PDF is still showing, and in Notes it does not', async ({
  page,
}) => {
  await installFakeMidi(page, { mode: 'allowed', devices: [{ id: KB, name: 'Fake Piano' }] });
  await createPiece(page, 'Memory Both');
  await page.getByTestId('upload-music').setInputFiles(waltzXml());
  await expect(page.locator('[data-piece-view="split"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas(page)).toBeVisible();
  await turnOn(page);
  const line = page.getByTestId('wait-memory-use-notes');
  await expect(line).toHaveCount(0);

  await page.getByTestId('wait-memory').check();
  await expect(line).toHaveText(strings.playAlong.wait.memoryUseNotes);
  await page.locator('[data-piece-view="notes"]').click();
  await expect(page.locator('[data-piece-view="notes"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(line).toHaveCount(0);
  await expect(page.getByTestId('wait-memory')).toBeChecked();
});

const micToggle = (page: Page) => page.getByTestId('wait-mic');
const micStatus = (page: Page) => page.getByTestId('wait-mic-status');

async function watchMicrophone(
  page: Page,
): Promise<() => Promise<{ opened: number; live: number }>> {
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    (window as unknown as { micStreams: MediaStream[] }).micStreams = streams;
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media) return;
    const ask = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await ask(constraints);
      streams.push(stream);
      return stream;
    };
  });
  return () =>
    page.evaluate(() => {
      const streams = (window as unknown as { micStreams: MediaStream[] }).micStreams;
      return {
        opened: streams.length,
        live: streams.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length,
      };
    });
}

test('the microphone hears an A while the music waits at an A and moves it on, silently', async ({
  page,
}) => {
  const voices = await watchVoices(page);
  const microphone = await watchMicrophone(page);
  await open(page, 'Mic Wait', undefined, true, aLineXml);
  await turnOn(page);
  await expect(micToggle(page)).toBeEnabled();
  await expect(micToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(micStatus(page)).toHaveCount(0);

  await start(page);
  expect(await waitingAt(page)).toEqual([69]);
  const stopped = await number(canvas(page), 'data-position');
  await page.waitForTimeout(700);
  expect(await number(canvas(page), 'data-position')).toBe(stopped);
  await expect(panel(page)).toHaveAttribute('data-notes', '0');
  expect(await microphone()).toEqual({ opened: 0, live: 0 });
  const before = (await voices()).length;

  await micToggle(page).click();
  await expect(micToggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => number(panel(page), 'data-notes'), { timeout: 15_000 }).toBe(1);
  await expect(panel(page)).toHaveAttribute('data-right', '1');
  await expect(panel(page)).toHaveAttribute('data-wrong', '0');
  await expect(micStatus(page)).toHaveText(strings.playAlong.wait.micListening('A2'));
  await expect
    .poll(() => number(canvas(page), 'data-position'), { timeout: 5000 })
    .toBeGreaterThan(0.2);
  expect(await microphone()).toEqual({ opened: 1, live: 1 });
  await page.waitForTimeout(300);
  expect((await voices()).length).toBe(before);

  await micToggle(page).click();
  await expect(micToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(micStatus(page)).toHaveCount(0);
  await expect.poll(async () => (await microphone()).live).toBe(0);
  expect((await microphone()).opened).toBe(1);
});

test('the microphone is let go when Rhythm is chosen, is not offered there, and never returns by itself', async ({
  page,
}) => {
  const microphone = await watchMicrophone(page);
  await open(page, 'Mic Modes', undefined, true, aLineXml);
  await turnOn(page);
  await start(page);
  await waitingAt(page);
  await micToggle(page).click();
  await expect.poll(async () => (await microphone()).live).toBe(1);

  await page.getByTestId('playalong-rhythm').click();
  await expect(page.getByTestId('rhythm-panel')).toBeVisible();
  await expect.poll(async () => (await microphone()).live).toBe(0);
  await expect(micToggle(page)).toBeDisabled();
  await expect(micToggle(page)).toHaveAttribute('title', tips.playAlong.micNotInRhythm);
  await expect(micToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(micStatus(page)).toHaveCount(0);

  await page.getByTestId('playalong-wait').click();
  await expect(panel(page)).toBeVisible();
  await expect(micToggle(page)).toBeEnabled();
  await expect(micToggle(page)).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(500);
  expect(await microphone()).toEqual({ opened: 1, live: 0 });

  await micToggle(page).click();
  await expect.poll(async () => (await microphone()).live).toBe(1);
  await page.getByTestId('playalong-wait').click();
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(async () => (await microphone()).live).toBe(0);
  await expect(micToggle(page)).toHaveCount(0);
});

test('leaving the piece lets the microphone go at once', async ({ page }) => {
  const microphone = await watchMicrophone(page);
  await open(page, 'Mic Leave', undefined, true, aLineXml);
  await turnOn(page);
  await start(page);
  await waitingAt(page);
  await micToggle(page).click();
  await expect.poll(async () => (await microphone()).live).toBe(1);

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect.poll(async () => (await microphone()).live).toBe(0);
  expect((await microphone()).opened).toBe(1);
});

test('the microphone toggle is in the Both and Notes views, with more or fewer controls', async ({
  page,
}) => {
  await installFakeMidi(page, { mode: 'allowed', devices: [{ id: KB, name: 'Fake Piano' }] });
  await createPiece(page, 'Mic Views');
  await page.getByTestId('upload-music').setInputFiles(aLineXml());
  await expect(canvas(page)).toBeVisible();
  await turnOn(page);
  for (const view of ['split', 'notes']) {
    const choice = page.locator(`[data-piece-view="${view}"]`);
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(micToggle(page)).toBeVisible();
    await page.getByTestId('playalong-compact').click();
    await expect(micToggle(page)).toBeVisible();
    await page.getByTestId('playalong-compact').click();
    await expect(micToggle(page)).toBeVisible();
  }
});
