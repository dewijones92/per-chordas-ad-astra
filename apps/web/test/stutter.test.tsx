import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StutterLine } from '../src/music/StutterLine.tsx';
import {
  LOOK_EVERY_SECONDS,
  playbackNumbersOf,
  StutterWatch,
  underrunsOf,
} from '../src/music/stutter.ts';
import { strings } from '../src/strings.ts';

const contextWith = (stats?: unknown) => ({
  currentTime: 0,
  ...(stats === undefined ? {} : { playbackStats: stats }),
});
const asContext = (ctx: object) => ctx as AudioContext;

describe('noticing that the sound stuttered', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stays quiet in a browser that does not count it, or counts it in another way', () => {
    expect(underrunsOf(contextWith())).toBeNull();
    expect(underrunsOf(contextWith(null))).toBeNull();
    expect(underrunsOf(contextWith({ underrunEvents: 1 }))).toBeNull();
    const onStutter = vi.fn();
    const watch = new StutterWatch(onStutter);
    const ctx = contextWith();
    watch.begin(asContext(ctx));
    ctx.currentTime = 60;
    watch.look(asContext(ctx), true);
    expect(onStutter).not.toHaveBeenCalled();
  });

  it('takes the numbers it knows from what the browser counts, and nothing else', () => {
    expect(playbackNumbersOf(contextWith())).toBeNull();
    const stats = { underrunEvents: 1, averageLatency: 0.02, totalDuration: Infinity, other: 5 };
    expect(playbackNumbersOf(contextWith(stats))).toEqual({
      underrunEvents: 1,
      averageLatency: 0.02,
    });
  });

  it('counts only what happened while the music played, and says so at most every few seconds', () => {
    const stats = { underrunEvents: 5, underrunDuration: 0.5 };
    const ctx = contextWith(stats);
    const onStutter = vi.fn();
    const watch = new StutterWatch(onStutter);
    watch.begin(asContext(ctx));
    ctx.currentTime = LOOK_EVERY_SECONDS;
    watch.look(asContext(ctx));
    expect(onStutter).not.toHaveBeenCalled();

    stats.underrunEvents = 7;
    stats.underrunDuration = 0.75;
    ctx.currentTime += LOOK_EVERY_SECONDS / 2;
    watch.look(asContext(ctx));
    expect(onStutter).not.toHaveBeenCalled();
    ctx.currentTime += LOOK_EVERY_SECONDS / 2;
    watch.look(asContext(ctx));
    expect(onStutter).toHaveBeenLastCalledWith(2);
    expect(console.info).toHaveBeenCalledExactlyOnceWith(
      'dewidebug sound stutter',
      expect.objectContaining({ underrunEvents: 2, underrunDuration: 0.25 }),
    );

    stats.underrunEvents = 8;
    watch.look(asContext(ctx), true);
    expect(onStutter).toHaveBeenLastCalledWith(3);
    watch.forget();
    expect(onStutter).toHaveBeenLastCalledWith(0);
  });

  it('is said in words, and not at all when nothing happened', () => {
    const { container, rerender, getByRole } = render(<StutterLine times={0} testId="line" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StutterLine times={3} testId="line" />);
    expect(getByRole('status')).toHaveTextContent(strings.common.stuttered(3));
  });
});
