import { SESSION_MINUTES_DEFAULT, SESSION_MINUTES_MAX, SESSION_MINUTES_MIN } from '@pcaa/shared';

export const MINUTE_MS = 60_000;
export const EXTRA_MINUTES = 2;
export const FINISH_PASS_CAP_MS = 90_000;

export interface SessionItem {
  key: string;
  name: string;
  href: string;
}

export type SessionPhase = 'running' | 'finishing' | 'timeUp' | 'summary';

export type SessionRounds = 1 | 2;

export const roundsFor = (twice: boolean): SessionRounds => (twice ? 2 : 1);

export const halfMinutes = (minutes: number): number => Math.max(1, Math.floor((minutes + 1) / 2));

export interface SessionState {
  items: readonly SessionItem[];
  index: number;
  rounds: SessionRounds;
  perRound: number;
  startedAt: number;
  finished: readonly number[];
  minutes: number;
  phase: SessionPhase;
  itemStartedAt: number;
  allowedMs: number;
  expiredAt: number | null;
  done: number;
  spentMs: number;
  gone: boolean;
}

export interface SessionSummary {
  done: number;
  total: number;
  minutes: number;
}

export function clampSessionMinutes(value: number): number {
  if (!Number.isFinite(value)) return SESSION_MINUTES_DEFAULT;
  return Math.min(SESSION_MINUTES_MAX, Math.max(SESSION_MINUTES_MIN, Math.round(value)));
}

export function startSession(
  items: readonly SessionItem[],
  minutes: number,
  now: number,
  rounds: SessionRounds = 1,
): SessionState | null {
  if (items.length === 0) return null;
  const whole = clampSessionMinutes(minutes);
  const each = rounds === 1 ? whole : halfMinutes(whole);
  return {
    items: Array.from({ length: rounds }, () => items).flat(),
    index: 0,
    rounds,
    perRound: items.length,
    startedAt: now,
    finished: [],
    minutes: each,
    phase: 'running',
    itemStartedAt: now,
    allowedMs: each * MINUTE_MS,
    expiredAt: null,
    done: 0,
    spentMs: 0,
    gone: false,
  };
}

export function markGone(state: SessionState): SessionState {
  return state.phase === 'summary' || state.gone ? state : { ...state, gone: true };
}

export function currentItem(state: SessionState): SessionItem | null {
  return state.items[state.index] ?? null;
}

export function roundOf(state: SessionState): number {
  return Math.floor(state.index / state.perRound) + 1;
}

export function finishedItems(state: SessionState): SessionItem[] {
  const seen = new Set<string>();
  const items: SessionItem[] = [];
  for (const index of state.finished) {
    const item = state.items[index];
    if (item && !seen.has(item.key)) {
      seen.add(item.key);
      items.push(item);
    }
  }
  return items;
}

export function isLastItem(state: SessionState): boolean {
  return state.index >= state.items.length - 1;
}

export function remainingMs(state: SessionState, now: number): number {
  if (state.phase === 'summary') return 0;
  return Math.max(0, state.allowedMs - (now - state.itemStartedAt));
}

export interface TickResult {
  state: SessionState;
  chime: boolean;
}

export function tick(state: SessionState, now: number, passInProgress: boolean): TickResult {
  if (state.phase === 'running' && remainingMs(state, now) === 0) {
    return {
      state: { ...state, phase: passInProgress ? 'finishing' : 'timeUp', expiredAt: now },
      chime: true,
    };
  }
  if (
    state.phase === 'finishing' &&
    state.expiredAt !== null &&
    now - state.expiredAt >= FINISH_PASS_CAP_MS
  ) {
    return { state: { ...state, phase: 'timeUp' }, chime: false };
  }
  return { state, chime: false };
}

export function settle(state: SessionState): SessionState {
  return state.phase === 'finishing' ? { ...state, phase: 'timeUp' } : state;
}

export function extend(state: SessionState, now: number): SessionState {
  if (state.phase === 'summary') return state;
  if (state.phase === 'running') {
    return { ...state, allowedMs: state.allowedMs + EXTRA_MINUTES * MINUTE_MS, expiredAt: null };
  }
  return {
    ...state,
    phase: 'running',
    itemStartedAt: now,
    allowedMs: EXTRA_MINUTES * MINUTE_MS,
    spentMs: spentOn(state, now),
    expiredAt: null,
  };
}

function spentOn(state: SessionState, now: number): number {
  return state.spentMs + Math.min(Math.max(0, now - state.itemStartedAt), state.allowedMs);
}

export function nextItem(state: SessionState, now: number): SessionState {
  if (state.phase === 'summary') return state;
  const done = state.done + 1;
  const spentMs = spentOn(state, now);
  const finished = [...state.finished, state.index];
  if (isLastItem(state))
    return { ...state, phase: 'summary', done, finished, spentMs, expiredAt: null };
  return {
    ...state,
    index: state.index + 1,
    finished,
    phase: 'running',
    itemStartedAt: now,
    allowedMs: state.minutes * MINUTE_MS,
    expiredAt: null,
    done,
    spentMs,
    gone: false,
  };
}

export function endSession(state: SessionState, now: number): SessionState {
  if (state.phase === 'summary') return state;
  const counts = state.phase !== 'running';
  return {
    ...state,
    phase: 'summary',
    done: state.done + (counts ? 1 : 0),
    finished: counts ? [...state.finished, state.index] : state.finished,
    spentMs: spentOn(state, now),
    expiredAt: null,
  };
}

export function summaryOf(state: SessionState): SessionSummary {
  return {
    done: state.done,
    total: state.items.length,
    minutes: Math.round(state.spentMs / MINUTE_MS),
  };
}
