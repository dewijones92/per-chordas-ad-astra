import { describe, expect, it } from 'vitest';
import {
  clampSessionMinutes,
  currentItem,
  endSession,
  EXTRA_MINUTES,
  extend,
  finishedItems,
  FINISH_PASS_CAP_MS,
  halfMinutes,
  isLastItem,
  markGone,
  MINUTE_MS,
  nextItem,
  remainingMs,
  roundOf,
  settle,
  startSession,
  summaryOf,
  tick,
  type SessionItem,
  type SessionState,
} from '../src/practice/timed-session.ts';

const T0 = Date.parse('2026-12-09T10:00:00.000Z');
const item = (key: string): SessionItem => ({ key, name: key, href: `/piece/${key}` });
const three = [item('a'), item('b'), item('c')];

function started(minutes = 5, items: readonly SessionItem[] = three): SessionState {
  const state = startSession(items, minutes, T0);
  if (!state) throw new Error('no session');
  return state;
}

describe('startSession', () => {
  it('opens on the first item with the whole time to run, and never on an empty list', () => {
    const s = started(5);
    expect(currentItem(s)).toEqual(item('a'));
    expect(s).toMatchObject({ phase: 'running', index: 0, done: 0, spentMs: 0, expiredAt: null });
    expect(remainingMs(s, T0)).toBe(5 * MINUTE_MS);
    expect(startSession([], 5, T0)).toBeNull();
  });

  it('keeps the minutes within what the setting allows, and falls back to five for nonsense', () => {
    expect(clampSessionMinutes(0)).toBe(1);
    expect(clampSessionMinutes(500)).toBe(60);
    expect(clampSessionMinutes(7.6)).toBe(8);
    expect(clampSessionMinutes(Number.NaN)).toBe(5);
    expect(started(0).minutes).toBe(1);
  });
});

describe('the countdown and time being up', () => {
  it('counts down from the start of the item and stops at zero', () => {
    const s = started(5);
    expect(remainingMs(s, T0 + 90_000)).toBe(5 * MINUTE_MS - 90_000);
    expect(remainingMs(s, T0 + 99 * MINUTE_MS)).toBe(0);
  });

  it('does nothing before the time is up', () => {
    const s = started(5);
    const result = tick(s, T0 + 5 * MINUTE_MS - 1, false);
    expect(result.state).toBe(s);
    expect(result.chime).toBe(false);
  });

  it('chimes once and waits when nothing is looping', () => {
    const s = started(5);
    const up = tick(s, T0 + 5 * MINUTE_MS, false);
    expect(up.chime).toBe(true);
    expect(up.state).toMatchObject({ phase: 'timeUp', index: 0, expiredAt: T0 + 5 * MINUTE_MS });
    const again = tick(up.state, T0 + 6 * MINUTE_MS, false);
    expect(again.state).toBe(up.state);
    expect(again.chime).toBe(false);
  });

  it('lets a looping pass finish: chimes now, then waits for the pass to end', () => {
    const s = started(5);
    const up = tick(s, T0 + 5 * MINUTE_MS, true);
    expect(up.chime).toBe(true);
    expect(up.state.phase).toBe('finishing');
    const waiting = tick(up.state, T0 + 5 * MINUTE_MS + 10_000, true);
    expect(waiting.state).toBe(up.state);
    expect(settle(up.state).phase).toBe('timeUp');
  });

  it('gives up waiting for a pass that never ends, so it cannot hang for ever', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, true).state;
    const early = tick(up, T0 + 5 * MINUTE_MS + FINISH_PASS_CAP_MS - 1, true);
    expect(early.state.phase).toBe('finishing');
    const late = tick(up, T0 + 5 * MINUTE_MS + FINISH_PASS_CAP_MS, true);
    expect(late.state.phase).toBe('timeUp');
    expect(late.chime).toBe(false);
  });

  it('settles only a session that is finishing a pass', () => {
    const running = started(5);
    expect(settle(running)).toBe(running);
    const waiting = tick(running, T0 + 5 * MINUTE_MS, false).state;
    expect(settle(waiting)).toBe(waiting);
  });
});

describe('more minutes', () => {
  it('adds two minutes to this item and runs again, from time up or while finishing', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    const more = extend(up, T0 + 5 * MINUTE_MS);
    expect(more).toMatchObject({ phase: 'running', expiredAt: null });
    expect(remainingMs(more, T0 + 5 * MINUTE_MS)).toBe(EXTRA_MINUTES * MINUTE_MS);
    const finishing = tick(started(5), T0 + 5 * MINUTE_MS, true).state;
    expect(extend(finishing, T0 + 5 * MINUTE_MS).phase).toBe('running');
  });

  it('counts the two minutes from the moment it is asked, however long the chime was left', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    const more = extend(up, T0 + 15 * MINUTE_MS);
    expect(remainingMs(more, T0 + 15 * MINUTE_MS)).toBe(EXTRA_MINUTES * MINUTE_MS);
    expect(tick(more, T0 + 15 * MINUTE_MS + 1_000, false).chime).toBe(false);
  });

  it('adds to the time still left when asked before time is up', () => {
    const more = extend(started(5), T0 + 3 * MINUTE_MS);
    expect(remainingMs(more, T0 + 3 * MINUTE_MS)).toBe((2 + EXTRA_MINUTES) * MINUTE_MS);
    expect(more.phase).toBe('running');
  });

  it('chimes again when the extra time runs out', () => {
    const more = extend(tick(started(5), T0 + 5 * MINUTE_MS, false).state, T0 + 5 * MINUTE_MS);
    expect(tick(more, T0 + 7 * MINUTE_MS - 1, false).chime).toBe(false);
    expect(tick(more, T0 + 7 * MINUTE_MS, false).chime).toBe(true);
  });
});

describe('next item', () => {
  it('moves on with a fresh full time, counting the item as done and the time really spent', () => {
    const s = nextItem(started(5), T0 + 3 * MINUTE_MS);
    expect(currentItem(s)).toEqual(item('b'));
    expect(s).toMatchObject({ phase: 'running', done: 1, spentMs: 3 * MINUTE_MS, expiredAt: null });
    expect(remainingMs(s, T0 + 3 * MINUTE_MS)).toBe(5 * MINUTE_MS);
  });

  it('gives the next item the original minutes, not the extra ones from the last', () => {
    const more = extend(tick(started(5), T0 + 5 * MINUTE_MS, false).state, T0 + 5 * MINUTE_MS);
    const s = nextItem(more, T0 + 6 * MINUTE_MS);
    expect(s.allowedMs).toBe(5 * MINUTE_MS);
  });

  it('shows the summary after the last item instead of going on', () => {
    let s = started(5, [item('a'), item('b')]);
    expect(isLastItem(s)).toBe(false);
    s = nextItem(s, T0 + 5 * MINUTE_MS);
    expect(isLastItem(s)).toBe(true);
    s = nextItem(s, T0 + 9 * MINUTE_MS);
    expect(s.phase).toBe('summary');
    expect(summaryOf(s)).toEqual({ done: 2, total: 2, minutes: 9 });
  });

  it('does nothing once the session is over', () => {
    const over = endSession(started(5), T0 + MINUTE_MS);
    expect(nextItem(over, T0 + 2 * MINUTE_MS)).toBe(over);
    expect(extend(over, T0 + 2 * MINUTE_MS)).toBe(over);
    expect(endSession(over, T0 + 3 * MINUTE_MS)).toBe(over);
  });
});

describe('ending the session', () => {
  it('counts the item as done only if its time was up, and sums the time really spent', () => {
    const early = endSession(started(5), T0 + 2 * MINUTE_MS);
    expect(summaryOf(early)).toEqual({ done: 0, total: 3, minutes: 2 });
    const timeUp = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    expect(summaryOf(endSession(timeUp, T0 + 6 * MINUTE_MS))).toEqual({
      done: 1,
      total: 3,
      minutes: 5,
    });
  });

  it('adds up several items, extra minutes included, and rounds to whole minutes', () => {
    let s = started(5);
    s = nextItem(s, T0 + 5 * MINUTE_MS);
    s = extend(tick(s, T0 + 10 * MINUTE_MS, false).state, T0 + 10 * MINUTE_MS);
    s = endSession(s, T0 + 12 * MINUTE_MS + 20_000);
    expect(summaryOf(s)).toEqual({ done: 1, total: 3, minutes: 12 });
  });

  it('never counts a negative time if the clock went backwards', () => {
    const s = endSession(started(5), T0 - 5_000);
    expect(s.spentMs).toBe(0);
  });
});

describe('the minutes counted are the minutes the countdown ran (ADR 0039 decision 12)', () => {
  it('leaves out the wait at Time’s up when Next is pressed', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;

    const next = nextItem(up, T0 + 9 * MINUTE_MS);

    expect(next.spentMs).toBe(5 * MINUTE_MS);
    expect(next.itemStartedAt).toBe(T0 + 9 * MINUTE_MS);
  });

  it('leaves out the wait when the session is ended after Time’s up', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;

    expect(endSession(up, T0 + 20 * MINUTE_MS).spentMs).toBe(5 * MINUTE_MS);
  });

  it('stops counting at the chime while a looping pass is let finish, too', () => {
    const finishing = tick(started(5), T0 + 5 * MINUTE_MS, true).state;
    expect(finishing.phase).toBe('finishing');

    expect(nextItem(finishing, T0 + 5 * MINUTE_MS + 40_000).spentMs).toBe(5 * MINUTE_MS);
    expect(nextItem(settle(finishing), T0 + 9 * MINUTE_MS).spentMs).toBe(5 * MINUTE_MS);
  });

  it('leaves out the wait before more minutes were asked for, and counts the extra ones', () => {
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    const more = extend(up, T0 + 15 * MINUTE_MS);

    expect(endSession(more, T0 + 15 * MINUTE_MS).spentMs).toBe(5 * MINUTE_MS);
    expect(endSession(more, T0 + 17 * MINUTE_MS).spentMs).toBe(7 * MINUTE_MS);
    expect(nextItem(more, T0 + 16 * MINUTE_MS).spentMs).toBe(6 * MINUTE_MS);
  });

  it('adds up the waits of every extension of one item', () => {
    const first = extend(tick(started(5), T0 + 5 * MINUTE_MS, false).state, T0 + 10 * MINUTE_MS);
    const second = extend(tick(first, T0 + 12 * MINUTE_MS, false).state, T0 + 20 * MINUTE_MS);

    expect(endSession(second, T0 + 21 * MINUTE_MS).spentMs).toBe(8 * MINUTE_MS);
  });

  it('counts the whole time when more minutes are asked for before Time’s up, and the next item starts clean', () => {
    const more = extend(started(5), T0 + 3 * MINUTE_MS);
    expect(endSession(more, T0 + 4 * MINUTE_MS).spentMs).toBe(4 * MINUTE_MS);

    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    const next = nextItem(extend(up, T0 + 9 * MINUTE_MS), T0 + 10 * MINUTE_MS);
    expect(next.spentMs).toBe(6 * MINUTE_MS);
    expect(endSession(next, T0 + 12 * MINUTE_MS).spentMs).toBe(8 * MINUTE_MS);
  });
});

describe('two rounds (ADR 0046)', () => {
  const two = (minutes = 4, list: readonly SessionItem[] = three): SessionState => {
    const state = startSession(list, minutes, T0, 2);
    if (!state) throw new Error('no session');
    return state;
  };
  const keys = (s: SessionState) => s.items.map((i) => i.key);

  it('is off unless asked for: one round, the full minutes, each item once', () => {
    const s = started(5);
    expect(s).toMatchObject({ rounds: 1, perRound: 3, minutes: 5 });
    expect(keys(s)).toEqual(['a', 'b', 'c']);
    expect(roundOf(s)).toBe(1);
    expect(startSession(three, 5, T0, 1)).toEqual(s);
  });

  it('walks the list twice, in the same order', () => {
    const s = two();
    expect(keys(s)).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    expect(s).toMatchObject({ rounds: 2, perRound: 3, index: 0, phase: 'running' });
  });

  it('halves each item’s minutes to a whole minute, rounding half up and never under one', () => {
    const halves = [1, 2, 3, 4, 5, 6, 7, 10, 59, 60].map(halfMinutes);
    expect(halves).toEqual([1, 1, 2, 2, 3, 3, 4, 5, 30, 30]);
    expect(two(5).minutes).toBe(3);
    expect(remainingMs(two(10), T0)).toBe(5 * MINUTE_MS);
    expect(remainingMs(two(1), T0)).toBe(MINUTE_MS);
    expect(two(0).minutes).toBe(1);
    expect(two(500).minutes).toBe(30);
  });

  it('says which round each item is in, and finishes after the sixth', () => {
    let s = two();
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(roundOf(s));
      s = nextItem(s, T0 + (i + 1) * 4 * MINUTE_MS);
    }
    expect(seen).toEqual([1, 1, 1, 2, 2, 2]);
    expect(s.phase).toBe('summary');
    expect(summaryOf(s)).toEqual({ done: 6, total: 6, minutes: 12 });
  });

  it('gives every item of round two the halved time, and chimes at it', () => {
    let s = two(4);
    for (let i = 0; i < 3; i++) s = nextItem(s, T0 + (i + 1) * 2 * MINUTE_MS);
    expect(roundOf(s)).toBe(2);
    expect(currentItem(s)).toEqual(item('a'));
    expect(s.allowedMs).toBe(2 * MINUTE_MS);
    const start = s.itemStartedAt;
    expect(tick(s, start + 2 * MINUTE_MS - 1, false).chime).toBe(false);
    expect(tick(s, start + 2 * MINUTE_MS, false).chime).toBe(true);
  });

  it('keeps the two extra minutes as they were, for this item only', () => {
    const more = extend(tick(two(4), T0 + 2 * MINUTE_MS, false).state, T0 + 2 * MINUTE_MS);
    expect(remainingMs(more, T0 + 2 * MINUTE_MS)).toBe(EXTRA_MINUTES * MINUTE_MS);
    expect(nextItem(more, T0 + 3 * MINUTE_MS).allowedMs).toBe(2 * MINUTE_MS);
  });

  it('plays a single item twice, and the second time is the last', () => {
    const s = two(4, [item('a')]);
    expect(keys(s)).toEqual(['a', 'a']);
    expect(isLastItem(s)).toBe(false);
    expect(isLastItem(nextItem(s, T0 + MINUTE_MS))).toBe(true);
  });

  it('never starts on an empty list', () => {
    expect(startSession([], 4, T0, 2)).toBeNull();
  });
});

describe('which items were finished, for the notes on the summary (ADR 0047)', () => {
  const keys = (list: readonly SessionItem[]) => list.map((i) => i.key);

  it('remembers when the session started, for deciding which notes are from an earlier one', () => {
    expect(started(5).startedAt).toBe(T0);
    expect(nextItem(started(5), T0 + 3 * MINUTE_MS).startedAt).toBe(T0);
  });

  it('lists nothing at the start', () => {
    expect(finishedItems(started(5))).toEqual([]);
  });

  it('counts an item finished by Next, early or at Time’s up, in the order it was finished', () => {
    let s = nextItem(started(5), T0 + MINUTE_MS);
    s = tick(s, T0 + 6 * MINUTE_MS, false).state;
    s = nextItem(s, T0 + 7 * MINUTE_MS);
    expect(keys(finishedItems(s))).toEqual(['a', 'b']);
    expect(s.done).toBe(2);
  });

  it('counts End as finishing the item only when its time was up', () => {
    expect(finishedItems(endSession(started(5), T0 + MINUTE_MS))).toEqual([]);
    const up = tick(started(5), T0 + 5 * MINUTE_MS, false).state;
    expect(keys(finishedItems(endSession(up, T0 + 6 * MINUTE_MS)))).toEqual(['a']);
    const finishing = tick(started(5), T0 + 5 * MINUTE_MS, true).state;
    expect(keys(finishedItems(endSession(finishing, T0 + 6 * MINUTE_MS)))).toEqual(['a']);
  });

  it('lists an item once when two rounds finished it twice', () => {
    let s = startSession([item('a'), item('b')], 4, T0, 2);
    if (!s) throw new Error('no session');
    for (let i = 0; i < 4; i++) s = nextItem(s, T0 + (i + 1) * MINUTE_MS);
    expect(s.phase).toBe('summary');
    expect(s.done).toBe(4);
    expect(keys(finishedItems(s))).toEqual(['a', 'b']);
  });
});

describe('an item that is gone', () => {
  it('is flagged on the current item only, keeps its clock, and clears on the next item', () => {
    const gone = markGone(started(5));
    expect(gone).toMatchObject({ gone: true, phase: 'running', index: 0 });
    expect(markGone(gone)).toBe(gone);
    const next = nextItem(gone, T0 + MINUTE_MS);
    expect(next).toMatchObject({ gone: false, index: 1, done: 1 });
  });

  it('is not flagged once the session has finished', () => {
    const over = endSession(started(5), T0 + MINUTE_MS);
    expect(markGone(over)).toBe(over);
  });
});
