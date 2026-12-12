import { BestMark } from '@pcaa/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';

const listBests = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: { listBests: (...args: unknown[]) => listBests(...args) as Promise<unknown> },
}));

import { BpmChart } from '../src/practice/BpmChart.tsx';
import { TempoHistory } from '../src/practice/TempoHistory.tsx';
import { localDay } from '../src/practice/stats.ts';
import { strings, tips } from '../src/strings.ts';

const KEY = 'etude/etude.pdf/m1';
const BIT = 'etude/a.mscz/b1';
const at = (day: number, hour = 9): string => new Date(2026, 11, day, hour).toISOString();
let serial = 0;
const nextId = (): string => `best-${String((serial += 1))}`;
const spot = (iso: string, bpm: number, key = KEY): BestMark =>
  BestMark.parse({ kind: 'best', id: nextId(), pieceId: 'etude', startedAt: iso, key, bpm });
const bit = (iso: string, speed: number, hand?: 'right'): BestMark =>
  BestMark.parse({
    kind: 'best',
    id: nextId(),
    pieceId: 'etude',
    startedAt: iso,
    key: BIT,
    speed,
    ...(hand ? { hand } : {}),
  });

const spotHistory = () => (
  <TempoHistory pieceId="etude" historyKey={KEY} kind="spot" name="Bars 17-32" target={100} />
);
const open = () => {
  fireEvent.click(screen.getByTestId('history-toggle'));
};
const points = () => screen.queryAllByTestId('bpm-point');

describe('📈 History, the best for each day on a hard spot or a hard bit', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    listBests.mockReset();
    listBests.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is one closed button until it is pressed, and asks for nothing yet', () => {
    render(spotHistory());

    const button = screen.getByTestId('history-toggle');
    expect(button).toHaveTextContent(strings.history.button);
    expect(button).toHaveAttribute('title', tips.history.button('Bars 17-32'));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('history-popover')).not.toBeInTheDocument();
    expect(listBests).not.toHaveBeenCalled();
  });

  it('shows ⏳ while the lines load, then a point for each day with the day’s best', async () => {
    let finish: (marks: BestMark[]) => void = () => undefined;
    listBests.mockReturnValue(
      new Promise<BestMark[]>((resolve) => {
        finish = resolve;
      }),
    );
    render(spotHistory());

    open();

    expect(listBests).toHaveBeenCalledWith('etude');
    expect(screen.getByTestId('history-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('history-status')).toHaveTextContent(strings.history.loading);
    expect(points()).toHaveLength(0);

    finish([spot(at(10, 9), 60), spot(at(10, 18), 70), spot(at(12), 85)]);

    await waitFor(() => {
      expect(points()).toHaveLength(2);
    });
    expect(points().map((p) => [p.getAttribute('data-day'), p.getAttribute('data-value')])).toEqual(
      [
        [localDay(at(10)), '70'],
        [localDay(at(12)), '85'],
      ],
    );
    expect(screen.queryByTestId('history-status')).not.toBeInTheDocument();
    expect(screen.getByTestId('history-summary')).toHaveTextContent(strings.history.summary(3, 2));
    expect(screen.getByTestId('history-popover')).toHaveTextContent(
      strings.history.title('Bars 17-32'),
    );
  });

  it('draws the spot’s target as a line on the chart', async () => {
    listBests.mockResolvedValue([spot(at(10), 60)]);
    render(spotHistory());

    open();

    expect(await screen.findByText(strings.practiceChart.target(100))).toBeInTheDocument();
  });

  it('says there is nothing yet when no best was ever beaten, with no chart', async () => {
    render(spotHistory());

    open();

    expect(await screen.findByTestId('history-empty')).toHaveTextContent(strings.history.empty);
    expect(points()).toHaveLength(0);
    expect(screen.queryByTestId('history-summary')).not.toBeInTheDocument();
  });

  it('ignores the lines of other spots and other pieces', async () => {
    listBests.mockResolvedValue([
      spot(at(10), 60),
      spot(at(11), 99, 'etude/etude.pdf/m2'),
      spot(at(12), 99, 'other/etude.pdf/m1'),
    ]);
    render(spotHistory());

    open();

    await waitFor(() => {
      expect(points()).toHaveLength(1);
    });
    expect(points()[0]).toHaveAttribute('data-value', '60');
  });

  it('says why it could not load, in red, and loads again on Retry', async () => {
    listBests.mockRejectedValueOnce(new Error('boom'));
    render(spotHistory());

    open();

    const failure = await screen.findByTestId('history-failed');
    expect(failure).toHaveTextContent(strings.history.failed('boom'));
    expect(failure).toHaveClass('error');
    expect(failure).toHaveAttribute('role', 'alert');

    listBests.mockResolvedValue([spot(at(10), 60)]);
    fireEvent.click(screen.getByTestId('history-retry'));

    await waitFor(() => {
      expect(points()).toHaveLength(1);
    });
    expect(screen.queryByTestId('history-failed')).not.toBeInTheDocument();
  });

  it('plots a hard bit as percent of speed, both hands together, with no target line', async () => {
    listBests.mockResolvedValue([bit(at(10), 0.65), bit(at(11), 0.9, 'right'), bit(at(12), 0.8)]);
    render(
      <TempoHistory pieceId="etude" historyKey={BIT} kind="bit" name="The run" target={null} />,
    );

    open();

    await waitFor(() => {
      expect(points()).toHaveLength(2);
    });
    expect(points().map((p) => p.getAttribute('data-value'))).toEqual(['65', '80']);
    expect(points()[0]?.textContent).toBe(tips.practiceChart.pointPercent(localDay(at(10)), 65));
    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      tips.practiceChart.summaryPercent(65, 80),
    );
    expect(screen.getByTestId('history-popover')).toHaveTextContent(
      strings.history.title('The run'),
    );
    expect(screen.queryByText(strings.practiceChart.target(100))).not.toBeInTheDocument();
  });

  it('closes with the toggle, Escape, the Close button or a press outside, and asks again when it is reopened', async () => {
    listBests.mockResolvedValue([spot(at(10), 60)]);
    render(
      <>
        <p data-testid="elsewhere">elsewhere</p>
        {spotHistory()}
      </>,
    );
    const popover = () => screen.queryByTestId('history-popover');

    open();
    await waitFor(() => {
      expect(points()).toHaveLength(1);
    });
    open();
    expect(popover()).not.toBeInTheDocument();

    open();
    expect(popover()).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(popover()).not.toBeInTheDocument();

    open();
    fireEvent.click(screen.getByTestId('history-close'));
    expect(popover()).not.toBeInTheDocument();

    open();
    fireEvent.pointerDown(screen.getByTestId('elsewhere'));
    expect(popover()).not.toBeInTheDocument();

    expect(screen.getByTestId('history-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(listBests).toHaveBeenCalledTimes(4);
  });

  it('stays open when the popover itself is pressed', async () => {
    listBests.mockResolvedValue([spot(at(10), 60)]);
    render(spotHistory());
    open();
    await waitFor(() => {
      expect(points()).toHaveLength(1);
    });

    fireEvent.pointerDown(screen.getByTestId('history-popover'));

    expect(screen.getByTestId('history-popover')).toBeInTheDocument();
  });

  it('floats over the page instead of taking room in the row it is opened from', async () => {
    listBests.mockResolvedValue([spot(at(10), 60)]);
    const { container } = render(spotHistory());

    open();

    const popover = await screen.findByTestId('history-popover');
    expect(container.contains(popover)).toBe(false);
    expect(popover.parentElement).toBe(document.body);
    expect(popover).toHaveAttribute('role', 'dialog');
    expect(popover).toHaveAttribute('aria-label', tips.history.panel('Bars 17-32'));
  });
});

describe('the BPM chart the history reuses', () => {
  it('says what it plots when given a percent, and uses the empty line it is given', () => {
    const { rerender } = render(
      <BpmChart points={[{ day: '2026-12-10', bpm: 65 }]} target={null} unit="percent" />,
    );
    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      tips.practiceChart.summaryPercent(65, 65),
    );

    rerender(<BpmChart points={[]} target={null} empty="nothing yet" />);
    expect(screen.getByText('nothing yet')).toBeInTheDocument();
  });

  it('keeps its own wording for the practice log’s tempo chart', () => {
    render(<BpmChart points={[{ day: '2026-12-10', bpm: 90 }]} target={120} />);

    expect(screen.getByRole('img')).toHaveAttribute(
      'aria-label',
      tips.practiceChart.summary(90, 90),
    );
    expect(screen.getByTestId('bpm-point')).toHaveAttribute('data-value', '90');
  });
});
