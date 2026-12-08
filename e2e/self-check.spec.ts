import { makeMusicXml, PIANO_WALTZ } from '../packages/fixtures/src/index.ts';
import { expect, test, type Page } from '@playwright/test';
import { clickBar, createPiece } from './support/helpers.ts';
import { strings, tips } from '../apps/web/src/strings.ts';

const panel = (page: Page) => page.getByTestId('selfcheck-panel');
const play = (page: Page) => page.getByTestId('playalong-play');

async function open(page: Page, title: string): Promise<void> {
  await createPiece(page, title, { pdf: false });
  await page.getByTestId('upload-music').setInputFiles({
    name: 'Fixture Waltz.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(makeMusicXml(PIANO_WALTZ)),
  });
  await expect(page.getByTestId('playalong-canvas')).toBeVisible();
  await page.getByTestId('playalong-countin').uncheck();
}

type AtPassEnd = 'press the key' | 'press the button' | 'pause';

function atNextPassEnd(page: Page, action: AtPassEnd): Promise<void> {
  return page.evaluate(
    (what) =>
      new Promise<void>((resolve, reject) => {
        const el = document.querySelector('[data-testid="selfcheck-panel"]');
        if (!el) {
          reject(new Error('no self-check panel'));
          return;
        }
        const before = el.getAttribute('data-passes');
        const watch = new MutationObserver(() => {
          if (el.getAttribute('data-passes') === before) return;
          watch.disconnect();
          if (what === 'press the key')
            document.dispatchEvent(new KeyboardEvent('keydown', { key: ';', bubbles: true }));
          else if (what === 'press the button')
            el.querySelector<HTMLElement>('[data-testid="selfcheck-wrong"]')?.click();
          else document.querySelector<HTMLElement>('[data-testid="playalong-play"]')?.click();
          resolve();
        });
        watch.observe(el, { attributes: true, attributeFilter: ['data-passes'] });
        setTimeout(() => {
          watch.disconnect();
          reject(new Error('no pass ended in time'));
        }, 25_000);
      }),
    action,
  );
}

test('a pass you mark wrong is not clean and one you leave alone is: the speed, the best speed and the trouble spots follow', async ({
  page,
}) => {
  await open(page, 'Self Check Gate');
  const speed = page.getByTestId('playalong-speed');
  const verdict = page.getByTestId('playalong-clean-verdict');
  const best = page.getByTestId('hard-bit-best');
  const strip = page.getByTestId('playalong-bars');
  const gate = page.getByTestId('playalong-clean');

  await page.getByLabel('Play-along speed').fill('50');
  await page.getByRole('button', { name: 'From here' }).click();
  await clickBar(page, 1);
  await page.getByRole('button', { name: 'To here' }).click();
  await expect(page.getByTestId('playalong-loop')).toContainText('Bars 1–1');
  page.once('dialog', (d) => void d.accept('Opening'));
  await page.getByTestId('save-hard-bit').click();
  await expect(page.getByTestId('hard-bit')).toHaveCount(1);
  await expect(best).toContainText('best 0%');

  await expect(gate).toHaveCount(0);
  await page.getByTestId('playalong-ramp').check();
  await expect(gate).toBeDisabled();
  await page.getByTestId('playalong-selfcheck').click();
  await expect(page.getByTestId('playalong-selfcheck')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toBeVisible();
  await expect(gate).toBeEnabled();
  await gate.check();

  const keyed = atNextPassEnd(page, 'press the key');
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await keyed;
  const paused = atNextPassEnd(page, 'pause');
  await expect(panel(page)).toHaveAttribute('data-last', 'clean');
  await expect(panel(page)).toHaveAttribute('data-marks', '1');
  await expect(speed).toHaveValue('52.5', { timeout: 10_000 });
  await expect(best).toContainText('best 50%');

  await paused;
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toHaveAttribute('data-last', 'wrong');
  await expect(panel(page)).toHaveAttribute('data-last-marks', '1');
  await expect(panel(page)).toHaveAttribute('data-passes', '2');
  await expect(page.getByTestId('selfcheck-last')).toHaveText(
    strings.playAlong.selfCheckBar.lastWrong(1),
  );
  await expect(verdict).toHaveAttribute('data-verdict', 'hold');
  await expect(verdict).toContainText(strings.playAlong.cleanNoMarked(52.5));
  await expect(speed).toHaveValue('52.5');
  await expect(best).toContainText('best 50%');
  await expect(strip).toHaveAttribute('data-hot', '1:1');

  await page.getByRole('button', { name: tips.playAlong.toStart }).click();
  const buttoned = atNextPassEnd(page, 'press the button');
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await buttoned;
  const pausedAgain = atNextPassEnd(page, 'pause');
  await expect(panel(page)).toHaveAttribute('data-last', 'clean');
  await expect(panel(page)).toHaveAttribute('data-marks', '1');
  await expect(best).not.toContainText('best 50%');

  await pausedAgain;
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toHaveAttribute('data-last', 'wrong');
  await expect(panel(page)).toHaveAttribute('data-last-marks', '1');
  await expect(verdict).toHaveAttribute('data-verdict', 'hold');
});

test('Self-check is a third judged mode: it shuts out the other two, is remembered, adds no line to the bar, and ; marks only while it is on', async ({
  page,
}) => {
  await open(page, 'Self Check Modes');
  const bar = strings.playAlong.selfCheckBar;
  const selfcheck = page.getByTestId('playalong-selfcheck');
  const rhythm = page.getByTestId('playalong-rhythm');
  const wait = page.getByTestId('playalong-wait');
  const barHeight = async () =>
    (await page.getByTestId('playalong-record').locator('..').boundingBox())?.height ?? -1;
  const heightBefore = await barHeight();
  expect(heightBefore).toBeGreaterThan(0);

  await expect(selfcheck).toHaveAttribute('aria-pressed', 'false');
  await expect(selfcheck).toHaveAttribute('title', tips.playAlong.selfCheck);
  await expect(selfcheck).toHaveText(strings.playAlong.selfCheck);
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press(';');
  await expect(panel(page)).toHaveCount(0);

  await selfcheck.click();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'true');
  await expect(rhythm).toHaveAttribute('aria-pressed', 'false');
  await expect(wait).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toBeVisible();
  await expect(page.getByTestId('selfcheck-now')).toHaveText(bar.ready);
  await expect(page.getByTestId('selfcheck-wrong')).toHaveAttribute(
    'title',
    tips.playAlong.selfCheckWrong,
  );
  await expect(page.getByTestId('selfcheck-last')).toHaveText(bar.none);
  await expect(page.getByTestId('rhythm-panel')).toHaveCount(0);
  await expect(page.getByTestId('wait-panel')).toHaveCount(0);
  expect(await barHeight()).toBe(heightBefore);

  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('selfcheck-now')).toHaveText(bar.playing);
  expect(await barHeight()).toBe(heightBefore);
  const marked = { count: 0 };
  await expect
    .poll(async () => {
      await page.keyboard.press(';');
      marked.count = Number(await panel(page).getAttribute('data-marks'));
      return marked.count;
    })
    .toBeGreaterThan(0);
  await expect(page.getByTestId('selfcheck-now')).toHaveText(bar.marks(marked.count));
  expect(await barHeight()).toBe(heightBefore);
  await play(page).click();
  await expect(play(page)).toHaveAttribute('aria-pressed', 'false');

  await rhythm.click();
  await expect(rhythm).toHaveAttribute('aria-pressed', 'true');
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId('rhythm-panel')).toBeVisible();
  await selfcheck.click();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'true');
  await expect(rhythm).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('rhythm-panel')).toHaveCount(0);
  await wait.click();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('wait-panel')).toBeVisible();
  await selfcheck.click();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'true');
  await expect(wait).toHaveAttribute('aria-pressed', 'false');

  await page.reload();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page)).toBeVisible();

  await selfcheck.click();
  await expect(selfcheck).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page)).toHaveCount(0);
  expect(await barHeight()).toBe(heightBefore);
});
