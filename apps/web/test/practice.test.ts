import type { PracticeSession } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import {
  bestBpmByDay,
  localDay,
  streakDays,
  totalMinutesSince,
  totalsByDay,
  weekStart,
} from '../src/practice/stats.ts';
import {
  elapsedMs,
  formatDuration,
  formatMinutes,
  heartbeat,
  idleTimer,
  pauseTimer,
  SLEEP_GAP_MS,
  startTimer,
} from '../src/practice/timer.ts';

const session = (
  startedAt: string,
  durationSec: number,
  bpm: number | null = null,
): PracticeSession =>
  ({ id: startedAt, pieceId: 'p', startedAt, durationSec, bpm, note: '' }) as PracticeSession;

describe('practice timer', () => {
  it('accumulates time across pauses', () => {
    let t = startTimer(idleTimer(), 1000);
    expect(startTimer(t, 5000)).toBe(t);
    t = pauseTimer(t, 4000);
    expect(pauseTimer(t, 9000)).toBe(t);
    expect(elapsedMs(t, 99_999)).toBe(3000);
    t = startTimer(t, 10_000);
    expect(t.startedAt).toBe(1000);
    expect(elapsedMs(t, 12_000)).toBe(5000);
  });

  describe('heartbeat', () => {
    const running = startTimer(idleTimer(), 1000);

    it('leaves a timer alone while the beats are close together, however slow a hidden tab ticks', () => {
      expect(heartbeat(running, 1250, 1500)).toEqual({ state: running, asleepMs: 0 });
      expect(heartbeat(running, 1250, 1250 + SLEEP_GAP_MS)).toEqual({
        state: running,
        asleepMs: 0,
      });
      expect(heartbeat(running, 1250, 1250 + 61_000).asleepMs).toBe(0);
    });

    it('pauses a running timer at the last beat when the gap is longer than the sleep gap', () => {
      const result = heartbeat(running, 8000, 8000 + SLEEP_GAP_MS + 1);

      expect(result.asleepMs).toBe(SLEEP_GAP_MS + 1);
      expect(result.state.runningSince).toBeNull();
      expect(result.state.startedAt).toBe(1000);
      expect(elapsedMs(result.state, 99_999_999)).toBe(7000);
    });

    it('counts again from a restart after a sleep, not from before it', () => {
      const asleep = heartbeat(running, 8000, 3_600_000).state;
      const resumed = startTimer(asleep, 3_700_000);

      expect(elapsedMs(resumed, 3_705_000)).toBe(7000 + 5000);
    });

    it('does nothing to a timer that is not running', () => {
      const paused = pauseTimer(running, 4000);

      expect(heartbeat(paused, 4000, 9_000_000)).toEqual({ state: paused, asleepMs: 0 });
      expect(heartbeat(idleTimer(), 0, 9_000_000).asleepMs).toBe(0);
    });

    it('never counts time before the timer started, whatever the last beat was', () => {
      const late = startTimer(idleTimer(), 500_000);

      const result = heartbeat(late, 1000, 500_000 + SLEEP_GAP_MS + 1);

      expect(result.asleepMs).toBe(SLEEP_GAP_MS + 1);
      expect(elapsedMs(result.state, 9_999_999)).toBe(0);
    });

    it('ignores a clock that went backwards', () => {
      expect(heartbeat(running, 9000, 2000)).toEqual({ state: running, asleepMs: 0 });
    });
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65_400)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
    expect(formatDuration(-5)).toBe('0:00');
    expect(formatMinutes(0)).toBe('0 min');
    expect([20, 600, 3600, 3900].map(formatMinutes)).toEqual([
      '1 min',
      '10 min',
      '1 h',
      '1 h 5 min',
    ]);
  });
});

describe('practice stats', () => {
  const sessions = [
    session('2026-10-05T09:00:00', 600, 80),
    session('2026-10-05T18:00:00', 300, 92),
    session('2026-10-06T09:00:00', 1200, null),
    session('2026-10-07T09:00:00', 120, 95),
  ];

  it('totals by local day', () => {
    expect(totalsByDay(sessions)).toEqual([
      { day: '2026-10-05', minutes: 15, sessions: 2 },
      { day: '2026-10-06', minutes: 20, sessions: 1 },
      { day: '2026-10-07', minutes: 2, sessions: 1 },
    ]);
    expect(totalMinutesSince(sessions, '2026-10-06')).toBe(22);
  });

  it('tracks the best clean tempo per day, skipping sessions with none', () => {
    expect(bestBpmByDay(sessions)).toEqual([
      { day: '2026-10-05', bpm: 92 },
      { day: '2026-10-07', bpm: 95 },
    ]);
  });

  it('counts a streak of consecutive days, forgiving today until it is over', () => {
    expect(streakDays(sessions, '2026-10-07')).toBe(3);
    expect(streakDays(sessions, '2026-10-08')).toBe(3);
    expect(streakDays(sessions, '2026-10-10')).toBe(0);
  });

  it('starts weeks on Monday', () => {
    expect(weekStart('2026-10-07T12:00:00')).toBe('2026-10-05');
    expect(localDay('2026-10-05T23:30:00')).toBe('2026-10-05');
  });
});
