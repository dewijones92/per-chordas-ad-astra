import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tick } from '../src/metronome/scheduler.ts';
import {
  barsLeft,
  beatIndex,
  pageEnds,
  TurnByBarsRun,
  turnsDue,
  type Countdown,
  type RunDeps,
} from '../src/score/turn-by-bars.ts';

const tickAt = (bar: number, beat: number): Tick => ({
  time: 0,
  bar,
  beat,
  sub: 0,
  kind: beat === 0 ? 'bar' : 'beat',
  bpm: 120,
});

describe('the bar maths of turning by bars', () => {
  it('numbers beats from the start, a bar being a whole number of beats', () => {
    expect(beatIndex(0, 0, 4)).toBe(0);
    expect(beatIndex(0, 3, 4)).toBe(3);
    expect(beatIndex(1, 0, 4)).toBe(4);
    expect(beatIndex(5, 2, 3)).toBe(17);
  });

  it('puts each page’s turn on the last beat of its last bar, counting on from the page before', () => {
    expect(pageEnds({ '1': 2, '2': 3, '3': 4 }, 1, 3, 4)).toEqual([
      { page: 1, firstBeat: 0, lastBeat: 7 },
      { page: 2, firstBeat: 8, lastBeat: 19 },
    ]);
    expect(pageEnds({ '1': 1, '2': 1 }, 1, 3, 3)).toEqual([
      { page: 1, firstBeat: 0, lastBeat: 2 },
      { page: 2, firstBeat: 3, lastBeat: 5 },
    ]);
  });

  it('starts at the page on screen, and the last page has no turn to make', () => {
    expect(pageEnds({ '1': 2, '2': 3, '3': 4 }, 2, 3, 4)).toEqual([
      { page: 2, firstBeat: 0, lastBeat: 11 },
    ]);
    expect(pageEnds({ '1': 2, '2': 3, '3': 4 }, 3, 3, 4)).toEqual([]);
    expect(pageEnds({ '1': 2 }, 1, 1, 4)).toEqual([]);
  });

  it('stops at the first page with no bars set, since it cannot know when to turn after it', () => {
    expect(pageEnds({ '1': 2, '3': 2 }, 1, 4, 4)).toEqual([
      { page: 1, firstBeat: 0, lastBeat: 7 },
    ]);
    expect(pageEnds({ '2': 2 }, 1, 3, 4)).toEqual([]);
    expect(pageEnds({}, 1, 3, 4)).toEqual([]);
    expect(pageEnds({ '1': 2 }, 1, 0, 4)).toEqual([]);
  });

  it('counts the turns that are due by a beat, never more than there are pages to turn', () => {
    const ends = [
      { page: 1, firstBeat: 0, lastBeat: 7 },
      { page: 2, firstBeat: 8, lastBeat: 19 },
    ];

    expect([0, 6, 7, 18, 19, 500].map((index) => turnsDue(ends, index))).toEqual([
      0, 0, 1, 1, 2, 2,
    ]);
    expect(turnsDue([], 40)).toBe(0);
  });

  it('counts the bars left including the one being played, so the last bar reads 1', () => {
    const end = { page: 1, firstBeat: 0, lastBeat: 7 };

    expect([0, 3, 4, 7].map((index) => barsLeft(end, index, 4))).toEqual([2, 2, 1, 1]);
    expect(barsLeft({ page: 1, firstBeat: 0, lastBeat: 11 }, 0, 4)).toBe(3);
    expect(barsLeft({ page: 1, firstBeat: 0, lastBeat: 2 }, 1, 3)).toBe(1);
  });

  it('counts a page that has not begun as all its bars, even from the last beat of the page before', () => {
    const next = { page: 2, firstBeat: 4, lastBeat: 15 };

    expect([3, 4, 7, 8].map((index) => barsLeft(next, index, 4))).toEqual([3, 3, 3, 2]);
  });
});

describe('TurnByBarsRun, the count from the metronome’s own ticks', () => {
  let turn: ReturnType<typeof vi.fn<() => void>>;
  let currentPage: ReturnType<typeof vi.fn<() => number | null>>;
  let run: TurnByBarsRun;
  let deps: RunDeps;

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    turn = vi.fn<() => void>();
    currentPage = vi.fn<() => number | null>(() => 1);
    deps = { pageBars: { '1': 2 }, pageCount: 3, beatsPerBar: 4, currentPage, turn };
    run = new TurnByBarsRun();
    run.configure(deps);
  });

  const play = (from: number, to: number, bpb = 4) => {
    for (let index = from; index <= to; index += 1) {
      run.observe(tickAt(Math.floor(index / bpb), index % bpb), true, true);
    }
  };
  const countdown = (): Countdown => run.getSnapshot();

  it('is idle and never turns while it is switched off, or while the metronome is stopped', () => {
    run.observe(tickAt(1, 3), true, false);
    run.observe(tickAt(1, 3), false, true);
    run.observe(null, false, true);

    expect(turn).not.toHaveBeenCalled();
    expect(countdown()).toEqual({ kind: 'idle' });
    expect(currentPage).not.toHaveBeenCalled();
  });

  it('turns on the last beat of the page’s last bar, and not a beat before', () => {
    play(0, 6);
    expect(turn).not.toHaveBeenCalled();

    play(7, 7);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('turns once for the page, however many times the same tick is seen, and not again on the next page', () => {
    play(0, 7);
    run.observe(tickAt(1, 3), true, true);
    run.observe(tickAt(1, 3), true, true);
    play(8, 30);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('counts from the page on screen when it starts, and asks for that page once', () => {
    currentPage.mockReturnValue(2);
    run.configure({ ...deps, pageBars: { '2': 1 } });

    play(0, 2);
    expect(turn).not.toHaveBeenCalled();
    play(3, 12);

    expect(turn).toHaveBeenCalledTimes(1);
    expect(currentPage).toHaveBeenCalledTimes(1);
  });

  it('carries on through consecutive pages, turning at the end of each', () => {
    run.configure({ ...deps, pageBars: { '1': 1, '2': 2, '3': 1 }, pageCount: 4 });
    const turnedBy: number[] = [];
    for (let index = 0; index <= 20; index += 1) {
      const before = turn.mock.calls.length;
      run.observe(tickAt(Math.floor(index / 4), index % 4), true, true);
      if (turn.mock.calls.length > before) turnedBy.push(index);
    }

    expect(turnedBy).toEqual([3, 11, 15]);
  });

  it('still turns when a tick was skipped past the end of a page, and for each page it skipped', () => {
    run.configure({ ...deps, pageBars: { '1': 2, '2': 1, '3': 1 }, pageCount: 4 });
    play(0, 5);

    run.observe(tickAt(2, 1), true, true);
    expect(turn).toHaveBeenCalledTimes(1);
    run.observe(tickAt(4, 0), true, true);
    expect(turn).toHaveBeenCalledTimes(3);
  });

  it('shows how many bars are left to turn, falling bar by bar and ending on 1', () => {
    run.configure({ ...deps, pageBars: { '1': 3 } });

    const seen: Countdown[] = [];
    for (const index of [0, 3, 4, 8, 11]) {
      run.observe(tickAt(Math.floor(index / 4), index % 4), true, true);
      seen.push(countdown());
    }

    expect(seen.map((c) => (c.kind === 'bars' ? c.bars : c.kind))).toEqual([3, 3, 2, 1, 'unset']);
    expect(seen[0]).toEqual({ kind: 'bars', page: 1, bars: 3 });
  });

  it('shows the count as soon as the metronome starts, before its first tick has been seen', () => {
    run.configure({ ...deps, pageBars: { '1': 2 } });

    run.observe(null, true, true);

    expect(countdown()).toEqual({ kind: 'bars', page: 1, bars: 2 });
    expect(turn).not.toHaveBeenCalled();
  });

  it('moves the count on to the next page after a turn, or says that page has no bars set', () => {
    run.configure({ ...deps, pageBars: { '1': 1, '2': 3 }, pageCount: 4 });
    play(0, 3);
    expect(countdown()).toEqual({ kind: 'bars', page: 2, bars: 3 });
    play(4, 15);

    expect(countdown()).toEqual({ kind: 'unset', page: 3 });
  });

  it('says the starting page has no bars set, and never turns without them', () => {
    run.configure({ ...deps, pageBars: {} });

    play(0, 40);

    expect(countdown()).toEqual({ kind: 'unset', page: 1 });
    expect(turn).not.toHaveBeenCalled();
  });

  it('shows nothing on the last page, where there is nowhere to turn to', () => {
    currentPage.mockReturnValue(3);
    run.configure({ ...deps, pageBars: { '1': 2, '2': 2, '3': 2 } });

    play(0, 10);

    expect(countdown()).toEqual({ kind: 'idle' });
    expect(turn).not.toHaveBeenCalled();
  });

  it('shows nothing before the score has pages', () => {
    run.configure({ ...deps, pageCount: 0 });

    play(0, 10);

    expect(countdown()).toEqual({ kind: 'idle' });
    expect(turn).not.toHaveBeenCalled();
  });

  it('forgets the count when the metronome stops, and starts again from the page on screen', () => {
    play(0, 7);
    expect(turn).toHaveBeenCalledTimes(1);

    run.observe(null, false, true);
    expect(countdown()).toEqual({ kind: 'idle' });
    currentPage.mockReturnValue(1);
    play(0, 7);

    expect(turn).toHaveBeenCalledTimes(2);
    expect(currentPage).toHaveBeenCalledTimes(2);
  });

  it('forgets the count when it is switched off, and counts again from the page on screen when it is switched on', () => {
    play(0, 5);
    run.observe(tickAt(1, 1), true, false);
    expect(countdown()).toEqual({ kind: 'idle' });

    currentPage.mockReturnValue(2);
    run.configure({ ...deps, pageBars: { '2': 1 } });
    run.observe(tickAt(2, 1), true, true);
    run.observe(tickAt(2, 2), true, true);
    expect(turn).not.toHaveBeenCalled();

    run.observe(tickAt(2, 3), true, true);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('counts the bar it was switched on in as the first bar, when the metronome was already running', () => {
    run.configure({ ...deps, pageBars: { '1': 2 } });

    run.observe(tickAt(5, 2), true, true);
    expect(countdown()).toEqual({ kind: 'bars', page: 1, bars: 2 });
    run.observe(tickAt(5, 3), true, true);
    run.observe(tickAt(6, 0), true, true);
    run.observe(tickAt(6, 2), true, true);
    expect(turn).not.toHaveBeenCalled();
    run.observe(tickAt(6, 3), true, true);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('counts a start that was seen late from its first bar line, not from the first tick it saw', () => {
    run.configure({ ...deps, pageBars: { '1': 1 } });

    run.observe(tickAt(0, 1), true, true);
    run.observe(tickAt(0, 2), true, true);
    expect(turn).not.toHaveBeenCalled();
    run.observe(tickAt(0, 3), true, true);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('picks up bars set while it runs, keeping what it has already turned', () => {
    run.configure({ ...deps, pageBars: { '1': 1 } });
    play(0, 3);
    expect(turn).toHaveBeenCalledTimes(1);
    expect(countdown()).toEqual({ kind: 'unset', page: 2 });

    run.configure({ ...deps, pageBars: { '1': 1, '2': 2 } });
    run.observe(tickAt(1, 0), true, true);

    expect(countdown()).toEqual({ kind: 'bars', page: 2, bars: 2 });
    play(5, 10);
    expect(turn).toHaveBeenCalledTimes(1);
    play(11, 11);
    expect(turn).toHaveBeenCalledTimes(2);
  });

  it('counts bars of other lengths: three beats to a bar', () => {
    run.configure({ ...deps, beatsPerBar: 3, pageBars: { '1': 2 } });

    play(0, 4, 3);
    expect(turn).not.toHaveBeenCalled();
    play(5, 5, 3);

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('tells its listeners only when the countdown changes, and hands back the same object until then', () => {
    run.configure({ ...deps, pageBars: { '1': 2 } });
    const listener = vi.fn<() => void>();
    const unsubscribe = run.subscribe(listener);

    run.observe(tickAt(0, 0), true, true);
    const first = countdown();
    expect(listener).toHaveBeenCalledTimes(1);
    run.observe(tickAt(0, 1), true, true);
    run.observe(tickAt(0, 2), true, true);
    expect(countdown()).toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);

    run.observe(tickAt(1, 0), true, true);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    run.observe(tickAt(1, 3), true, true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('starts idle, with a snapshot that does not change on its own', () => {
    expect(countdown()).toEqual({ kind: 'idle' });
    expect(countdown()).toBe(run.getSnapshot());
  });
});
