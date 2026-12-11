import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: { addSession: vi.fn() },
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({ settings: { bpm: 90 } }),
}));

import { PracticeTimer } from '../src/practice/PracticeTimer.tsx';
import { strings } from '../src/strings.ts';

const MINUTE_MS = 60_000;

const clock = () => screen.getByTestId('practice-clock');
const startButton = () => screen.getByTestId('practice-start');
const elapse = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const sleepFor = (ms: number) => {
  act(() => {
    vi.setSystemTime(Date.now() + ms);
  });
  elapse(250);
};

describe('the practice timer when the laptop sleeps', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'],
    });
    vi.setSystemTime(Date.parse('2026-12-11T10:00:00.000Z'));
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    localStorage.clear();
    render(<PracticeTimer pieceId="etude" onLogged={vi.fn()} />);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('leaves out the time asleep, stops at the last tick, and says so', () => {
    fireEvent.click(startButton());
    elapse(2000);
    expect(clock()).toHaveTextContent('0:02');

    sleepFor(30 * MINUTE_MS);

    expect(clock()).toHaveTextContent('0:02');
    expect(startButton()).toHaveTextContent(strings.timer.resume);
    expect(screen.getByTestId('practice-slept')).toHaveTextContent(strings.timer.slept(30));
    elapse(10_000);
    expect(clock()).toHaveTextContent('0:02');
  });

  it('counts only the time after Resume once it has been pressed, and drops the notice', () => {
    fireEvent.click(startButton());
    elapse(2000);
    sleepFor(30 * MINUTE_MS);

    fireEvent.click(startButton());
    elapse(3000);

    expect(clock()).toHaveTextContent('0:05');
    expect(startButton()).toHaveTextContent(strings.common.pause);
    expect(screen.queryByTestId('practice-slept')).toBeNull();
  });

  it('does not mistake a hidden tab with throttled timers, a minute between ticks, for sleep', () => {
    fireEvent.click(startButton());
    elapse(2000);

    sleepFor(MINUTE_MS);

    expect(clock()).toHaveTextContent('1:02');
    expect(startButton()).toHaveTextContent(strings.common.pause);
    expect(screen.queryByTestId('practice-slept')).toBeNull();
  });

  it('says nothing when the timer was paused while the laptop slept', () => {
    fireEvent.click(startButton());
    elapse(2000);
    fireEvent.click(startButton());

    sleepFor(30 * MINUTE_MS);

    expect(clock()).toHaveTextContent('0:02');
    expect(screen.queryByTestId('practice-slept')).toBeNull();
  });
});
