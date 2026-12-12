import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../src/strings.ts';

const chime = vi.fn();
const unlockAudio = vi.fn();

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({ chime, unlockAudio }),
}));

import { NEXT_TIME_MAX, TrackRef } from '@pcaa/shared';
import { readResume } from '../src/resume/resume.ts';
import type { MicRecordingHandlers } from '../src/looper/mic-recording.ts';
import { useRecorder, type RecorderDeps, type RecorderState } from '../src/looper/use-recorder.ts';
import { useSessionBridge, type SessionBridge } from '../src/practice/session-bridge.ts';
import {
  SessionCard,
  TimedSessionProvider,
  useSessionOpenNonce,
  useTimedSession,
  type TimedSessionApi,
} from '../src/practice/TimedSession.tsx';
import { MINUTE_MS, type SessionItem } from '../src/practice/timed-session.ts';

const items: SessionItem[] = [
  { key: 'a', name: '‘Opening’ in Waltz', href: '/piece/waltz?bit=b1&file=waltz.mscz' },
  { key: 'b', name: 'Etude', href: '/piece/etude' },
];

const seen: { api: TimedSessionApi | null; bridge: SessionBridge | null; nonce: number } = {
  api: null,
  bridge: null,
  nonce: 0,
};

function Probe() {
  const api = useTimedSession();
  const bridge = useSessionBridge();
  const nonce = useSessionOpenNonce();
  useEffect(() => {
    seen.api = api;
    seen.bridge = bridge;
    seen.nonce = nonce;
  });
  return null;
}

const api = (): TimedSessionApi => {
  if (!seen.api) throw new Error('not rendered');
  return seen.api;
};
const bridge = (): SessionBridge => {
  if (!seen.bridge) throw new Error('not rendered');
  return seen.bridge;
};
const here = () => window.location.pathname + window.location.search;
const phase = () => screen.getByTestId('session-card').getAttribute('data-phase');
const elapse = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

function mount() {
  render(
    <TimedSessionProvider>
      <Probe />
      <SessionCard variant="float" />
    </TimedSessionProvider>,
  );
}

describe('the timed Practise today session', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'],
    });
    vi.setSystemTime(Date.parse('2026-12-09T10:00:00.000Z'));
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    window.history.pushState(null, '', '/');
    chime.mockClear();
    unlockAudio.mockClear();
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const setTabVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };

  describe('after the tab was in the background, where timers are throttled', () => {
    const startThenLoseTime = () => {
      mount();
      act(() => {
        api().start(items, 5);
      });
      setTabVisibility('hidden');
      vi.setSystemTime(Date.now() + 6 * MINUTE_MS);
      expect(chime).not.toHaveBeenCalled();
      expect(phase()).toBe('running');
    };

    it('chimes and shows the choices at once when the tab becomes visible', () => {
      startThenLoseTime();
      setTabVisibility('visible');
      expect(chime).toHaveBeenCalledTimes(1);
      expect(phase()).toBe('timeUp');
      elapse(2000);
      expect(chime).toHaveBeenCalledTimes(1);
    });

    it('checks nothing when the tab is only becoming hidden', () => {
      startThenLoseTime();
      setTabVisibility('hidden');
      expect(chime).not.toHaveBeenCalled();
      expect(phase()).toBe('running');
    });

    it('lets a looping pass finish, exactly as the ordinary check does', () => {
      mount();
      act(() => {
        bridge().register({ playingLoop: () => true, pause: vi.fn() });
        api().start(items, 5);
      });
      setTabVisibility('hidden');
      vi.setSystemTime(Date.now() + 6 * MINUTE_MS);
      setTabVisibility('visible');
      expect(chime).toHaveBeenCalledTimes(1);
      expect(phase()).toBe('finishing');
    });
  });

  it('shows nothing until it starts, then opens the first item and counts down', () => {
    mount();
    expect(screen.queryByTestId('session-card')).toBeNull();
    act(() => {
      api().start(items, 5);
    });
    expect(here()).toBe('/piece/waltz?bit=b1&file=waltz.mscz');
    expect(unlockAudio).toHaveBeenCalledTimes(1);
    expect(seen.nonce).toBe(1);
    expect(phase()).toBe('running');
    expect(screen.getByTestId('session-item')).toHaveTextContent(
      strings.session.item(1, 2, '‘Opening’ in Waltz'),
    );
    expect(screen.getByTestId('session-clock')).toHaveTextContent(strings.session.left('5:00'));
    elapse(90_000);
    expect(screen.getByTestId('session-clock')).toHaveTextContent(strings.session.left('3:30'));
    expect(chime).not.toHaveBeenCalled();
  });

  it('shows no round at all when it is not two rounds', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    expect(screen.queryByTestId('session-round')).toBeNull();
    expect(screen.getByTestId('session-item')).toHaveTextContent(
      strings.session.item(1, 2, '‘Opening’ in Waltz'),
    );
  });

  it('with two rounds halves the time, says the round, and comes back to the first item for round two', () => {
    mount();
    act(() => {
      api().start(items, 4, 2);
    });
    expect(screen.getByTestId('session-round')).toHaveTextContent(strings.session.round(1, 2));
    expect(screen.getByTestId('session-item')).toHaveTextContent(
      strings.session.item(1, 4, '‘Opening’ in Waltz'),
    );
    expect(screen.getByTestId('session-clock')).toHaveTextContent(strings.session.left('2:00'));

    act(() => {
      api().next();
    });
    expect(here()).toBe('/piece/etude');
    expect(screen.getByTestId('session-round')).toHaveTextContent(strings.session.round(1, 2));

    act(() => {
      api().next();
    });
    expect(here()).toBe('/piece/waltz?bit=b1&file=waltz.mscz');
    expect(screen.getByTestId('session-round')).toHaveTextContent(strings.session.round(2, 2));
    expect(screen.getByTestId('session-item')).toHaveTextContent(
      strings.session.item(3, 4, '‘Opening’ in Waltz'),
    );
    expect(screen.getByTestId('session-clock')).toHaveTextContent(strings.session.left('2:00'));
    expect(seen.nonce).toBe(3);

    elapse(2 * MINUTE_MS + 500);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('timeUp');
  });

  it('chimes and waits when time is up with nothing looping, and never moves by itself', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    elapse(5 * MINUTE_MS + 500);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('timeUp');
    expect(screen.getByTestId('session-status')).toHaveTextContent(strings.session.timeUp);
    elapse(20 * MINUTE_MS);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('timeUp');
    expect(here()).toBe('/piece/waltz?bit=b1&file=waltz.mscz');
    expect(seen.nonce).toBe(1);
  });

  it('lets a looping pass finish, then pauses play-along and shows the choices', () => {
    mount();
    const pause = vi.fn();
    let unregister: () => void = () => undefined;
    act(() => {
      unregister = bridge().register({ playingLoop: () => true, pause });
      api().start(items, 5);
    });
    elapse(5 * MINUTE_MS + 500);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('finishing');
    expect(screen.getByTestId('session-status')).toHaveTextContent(strings.session.finishing);
    expect(pause).not.toHaveBeenCalled();

    act(() => {
      bridge().passEnded();
    });
    elapse(10);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(phase()).toBe('timeUp');
    expect(chime).toHaveBeenCalledTimes(1);
    unregister();
  });

  it('ignores a loop pass ending while there is still time, and a stop with no pass to finish', () => {
    mount();
    const pause = vi.fn();
    act(() => {
      bridge().register({ playingLoop: () => true, pause });
      api().start(items, 5);
    });
    act(() => {
      bridge().passEnded();
      bridge().playbackStopped();
    });
    elapse(10);
    expect(phase()).toBe('running');
    expect(pause).not.toHaveBeenCalled();
  });

  it('settles at once, without pausing again, if play-along is stopped while finishing a pass', () => {
    mount();
    const pause = vi.fn();
    act(() => {
      bridge().register({ playingLoop: () => true, pause });
      api().start(items, 1);
    });
    elapse(MINUTE_MS + 500);
    expect(phase()).toBe('finishing');
    act(() => {
      bridge().playbackStopped();
    });
    expect(phase()).toBe('timeUp');
    expect(pause).not.toHaveBeenCalled();
  });

  it('stops waiting for a pass that never ends', () => {
    mount();
    act(() => {
      bridge().register({ playingLoop: () => true, pause: vi.fn() });
      api().start(items, 1);
    });
    elapse(MINUTE_MS + 500);
    expect(phase()).toBe('finishing');
    elapse(90_000);
    expect(phase()).toBe('timeUp');
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('adds two minutes on request and chimes again when they run out', () => {
    mount();
    act(() => {
      api().start(items, 1);
    });
    elapse(MINUTE_MS + 500);
    expect(phase()).toBe('timeUp');
    fireEvent.click(screen.getByTestId('session-more'));
    expect(phase()).toBe('running');
    elapse(500);
    expect(screen.getByTestId('session-clock')).toHaveTextContent(strings.session.left('1:59'));
    elapse(2 * MINUTE_MS);
    expect(phase()).toBe('timeUp');
    expect(chime).toHaveBeenCalledTimes(2);
  });

  it('opens the next item only when asked, finishing with a summary after the last', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    elapse(5 * MINUTE_MS + 500);
    expect(here()).toBe('/piece/waltz?bit=b1&file=waltz.mscz');
    fireEvent.click(screen.getByTestId('session-next'));
    expect(here()).toBe('/piece/etude');
    expect(seen.nonce).toBe(2);
    expect(phase()).toBe('running');
    expect(screen.getByTestId('session-next')).toHaveTextContent(strings.session.finishList);
    elapse(2 * MINUTE_MS);
    fireEvent.click(screen.getByTestId('session-next'));
    expect(phase()).toBe('summary');
    expect(seen.nonce).toBe(2);
    expect(screen.getByTestId('session-summary')).toHaveTextContent(
      strings.session.summary(2, 2, 7),
    );
    fireEvent.click(screen.getByTestId('session-close'));
    expect(screen.queryByTestId('session-card')).toBeNull();
  });

  it('counts the minutes the countdown ran, not the wait at Time’s up before Next', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    elapse(5 * MINUTE_MS + 500);
    expect(phase()).toBe('timeUp');
    elapse(10 * MINUTE_MS);
    fireEvent.click(screen.getByTestId('session-next'));
    elapse(MINUTE_MS);
    fireEvent.click(screen.getByTestId('session-next'));

    expect(phase()).toBe('summary');
    expect(screen.getByTestId('session-summary')).toHaveTextContent(
      strings.session.summary(2, 2, 6),
    );
  });

  it('ends early on request, counting only the time really spent', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    elapse(2 * MINUTE_MS);
    fireEvent.click(screen.getByTestId('session-end'));
    expect(screen.getByTestId('session-summary')).toHaveTextContent(
      strings.session.summary(0, 2, 2),
    );
    elapse(10 * MINUTE_MS);
    expect(chime).not.toHaveBeenCalled();
  });

  it('keeps one session at a time, and an empty list never starts', () => {
    mount();
    act(() => {
      api().start([], 5);
    });
    expect(screen.queryByTestId('session-card')).toBeNull();
    act(() => {
      api().start(items, 5);
    });
    window.history.pushState(null, '', '/log');
    act(() => {
      api().start([items[1]!], 9);
    });
    expect(here()).toBe('/log');
    expect(screen.getByTestId('session-item')).toHaveTextContent('Opening');
  });

  it('forgets a play-along that went away, so a later pass end cannot pause a dead player', () => {
    mount();
    const pause = vi.fn();
    let unregister: () => void = () => undefined;
    act(() => {
      unregister = bridge().register({ playingLoop: () => true, pause });
      api().start(items, 1);
    });
    unregister();
    elapse(MINUTE_MS + 500);
    expect(phase()).toBe('timeUp');
    expect(pause).not.toHaveBeenCalled();
  });

  it('says so on the card when the page it opened is gone, and Next and End still work', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    act(() => {
      bridge().itemGone('/piece/waltz');
    });
    expect(screen.getByTestId('session-gone')).toHaveTextContent(strings.session.itemGone);
    expect(phase()).toBe('running');

    fireEvent.click(screen.getByTestId('session-next'));
    expect(here()).toBe('/piece/etude');
    expect(screen.queryByTestId('session-gone')).toBeNull();

    act(() => {
      bridge().itemGone('/piece/etude');
    });
    expect(screen.getByTestId('session-gone')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('session-end'));
    expect(screen.getByTestId('session-summary')).toBeInTheDocument();
  });

  describe('Next while a recorded take has not been kept', () => {
    const realCreate = URL.createObjectURL;
    const realRevoke = URL.revokeObjectURL;
    const mic: { handlers: MicRecordingHandlers | null } = { handlers: null };
    const seenRecorder: { current: RecorderState | null } = { current: null };
    const recorderDeps: Partial<RecorderDeps> = {
      start: (handlers) => {
        mic.handlers = handlers;
        return { stop: vi.fn(), cancel: vi.fn() };
      },
      toWav: () => Promise.resolve({ wav: new ArrayBuffer(100), seconds: 2.5 }),
      upload: () => Promise.resolve(TrackRef.parse({ file: 'take.wav', name: 'take' })),
      now: () => new Date(2026, 11, 9, 14, 5),
    };

    function RecorderProbe() {
      const recorder = useRecorder({
        pieceId: 'waltz',
        onRecorded: () => undefined,
        onKept: () => undefined,
        deps: recorderDeps,
      });
      useEffect(() => {
        seenRecorder.current = recorder;
      });
      return null;
    }

    const recorder = (): RecorderState => {
      if (!seenRecorder.current) throw new Error('not rendered');
      return seenRecorder.current;
    };

    const handlers = (): MicRecordingHandlers => {
      if (!mic.handlers) throw new Error('the recorder was never started');
      return mic.handlers;
    };

    const mountWithRecorder = () => {
      render(
        <TimedSessionProvider>
          <Probe />
          <RecorderProbe />
          <SessionCard variant="float" />
        </TimedSessionProvider>,
      );
    };

    const recordATake = async () => {
      act(() => {
        recorder().start();
      });
      act(() => {
        handlers().onRecording();
      });
      await act(async () => {
        handlers().onFinished(new Blob([new Uint8Array(10)], { type: 'audio/webm' }));
        await Promise.resolve();
      });
      expect(recorder().recording).not.toBeNull();
    };

    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:take');
      URL.revokeObjectURL = vi.fn();
      mic.handlers = null;
      seenRecorder.current = null;
    });

    afterEach(() => {
      URL.createObjectURL = realCreate;
      URL.revokeObjectURL = realRevoke;
    });

    it('asks first, and stays on the item when the answer is no', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });
      await recordATake();

      fireEvent.click(screen.getByTestId('session-next'));

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(confirm).toHaveBeenCalledWith(strings.session.unkeptTakeConfirm);
      expect(here()).toBe('/piece/waltz?bit=b1&file=waltz.mscz');
      expect(seen.nonce).toBe(1);
      expect(phase()).toBe('running');
      expect(screen.getByTestId('session-item')).toHaveTextContent('Opening');
      expect(recorder().recording).not.toBeNull();
    });

    it('opens the next item when the answer is yes', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });
      await recordATake();

      fireEvent.click(screen.getByTestId('session-next'));

      expect(confirm).toHaveBeenCalledTimes(1);
      expect(here()).toBe('/piece/etude');
      expect(seen.nonce).toBe(2);
    });

    it('does not ask when there is no take', () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });

      fireEvent.click(screen.getByTestId('session-next'));

      expect(confirm).not.toHaveBeenCalled();
      expect(here()).toBe('/piece/etude');
    });

    it('does not ask once the take has been kept as a track', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });
      await recordATake();
      await act(async () => {
        recorder().keepAsTrack();
        await Promise.resolve();
      });
      expect(recorder().keep.kind).toBe('saved');

      fireEvent.click(screen.getByTestId('session-next'));

      expect(confirm).not.toHaveBeenCalled();
      expect(here()).toBe('/piece/etude');
    });

    it('does not ask when Next only finishes the list, since the take stays where it is', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });
      fireEvent.click(screen.getByTestId('session-next'));
      expect(here()).toBe('/piece/etude');
      await recordATake();

      fireEvent.click(screen.getByTestId('session-next'));

      expect(confirm).not.toHaveBeenCalled();
      expect(phase()).toBe('summary');
    });

    it('does not ask when the session is ended, which navigates nowhere', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mountWithRecorder();
      act(() => {
        api().start(items, 5);
      });
      await recordATake();

      fireEvent.click(screen.getByTestId('session-end'));

      expect(confirm).not.toHaveBeenCalled();
      expect(phase()).toBe('summary');
    });
  });

  it('does not call the item gone when some other page is missing', () => {
    mount();
    act(() => {
      api().start(items, 5);
    });
    act(() => {
      bridge().itemGone('/piece/somewhere-else');
    });
    expect(screen.queryByTestId('session-gone')).toBeNull();
  });

  describe('the next-time note (ADR 0047)', () => {
    const OPENING = '‘Opening’ in Waltz';
    const earlier = Date.parse('2026-12-08T10:00:00.000Z');
    const stored = () => readResume().nextTime;
    const timeUp = (ms = 5 * MINUTE_MS + 500) => {
      elapse(ms);
      expect(phase()).toBe('timeUp');
    };
    const typeNote = (text: string) => {
      fireEvent.change(screen.getByTestId('session-note'), { target: { value: text } });
    };
    const startSession = (rounds?: 1 | 2) => {
      mount();
      act(() => {
        api().start(items, rounds === 2 ? 4 : 5, rounds);
      });
    };

    beforeEach(() => {
      localStorage.clear();
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('{}'))),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });

    it('offers no line while the item is running, and one short line at Time’s up', () => {
      startSession();
      expect(screen.queryByTestId('session-note')).toBeNull();
      timeUp();
      const input = screen.getByLabelText(strings.session.noteLabel);
      expect(input).toBe(screen.getByTestId('session-note'));
      expect(input).toHaveAttribute('maxlength', String(NEXT_TIME_MAX));
      expect(input).toHaveValue('');
    });

    it('saves the line under the item’s key and name when Next is pressed, and says so', () => {
      startSession();
      timeUp();
      typeNote('  slow down   in bar 3 ');
      fireEvent.click(screen.getByTestId('session-next'));

      expect(stored()['a']).toMatchObject({ text: 'slow down in bar 3', label: OPENING });
      expect(screen.getByTestId('session-note-status')).toHaveTextContent(
        strings.session.noteSaved(OPENING),
      );
      expect(here()).toBe('/piece/etude');
      expect(screen.queryByTestId('session-note')).toBeNull();
      timeUp();
      expect(screen.getByTestId('session-note')).toHaveValue('');
    });

    it('saves nothing, and says nothing, for an empty line', () => {
      startSession();
      timeUp();
      typeNote('   ');
      fireEvent.click(screen.getByTestId('session-next'));

      expect(stored()).toEqual({});
      expect(screen.queryByTestId('session-note-status')).toBeNull();
    });

    it('keeps what was typed through ➕ 2 more minutes', () => {
      startSession();
      timeUp();
      typeNote('keep me');
      fireEvent.click(screen.getByTestId('session-more'));
      expect(phase()).toBe('running');
      timeUp(2 * MINUTE_MS + 500);

      expect(screen.getByTestId('session-note')).toHaveValue('keep me');
    });

    it('saves the line when the session is ended after Time’s up', () => {
      startSession();
      timeUp();
      typeNote('for later');
      fireEvent.click(screen.getByTestId('session-end'));

      expect(phase()).toBe('summary');
      expect(stored()['a']).toMatchObject({ text: 'for later', label: OPENING });
    });

    it('offers no line for an item whose time was not up when the session is ended', () => {
      startSession();
      fireEvent.click(screen.getByTestId('session-end'));

      expect(phase()).toBe('summary');
      expect(stored()).toEqual({});
      expect(screen.queryAllByTestId('session-summary-note')).toHaveLength(0);
    });

    it('clears a note left in an earlier session when the item is finished with no new line', () => {
      localStorage.setItem(
        'pcaa.resume.v2',
        JSON.stringify({ nextTime: { a: { text: 'old', label: OPENING, at: earlier } } }),
      );
      startSession();
      fireEvent.click(screen.getByTestId('session-next'));

      expect(stored()['a']).toMatchObject({ text: '' });
    });

    it('replaces a note left in an earlier session with the new line', () => {
      localStorage.setItem(
        'pcaa.resume.v2',
        JSON.stringify({ nextTime: { a: { text: 'old', label: OPENING, at: earlier } } }),
      );
      startSession();
      timeUp();
      typeNote('new');
      fireEvent.click(screen.getByTestId('session-next'));

      expect(stored()['a']).toMatchObject({ text: 'new', label: OPENING });
    });

    it('keeps a note written earlier in the same session when round two finishes that item', () => {
      startSession(2);
      timeUp(2 * MINUTE_MS + 500);
      typeNote('keep me');
      fireEvent.click(screen.getByTestId('session-next'));
      fireEvent.click(screen.getByTestId('session-next'));
      expect(screen.getByTestId('session-round')).toHaveTextContent(strings.session.round(2, 2));
      fireEvent.click(screen.getByTestId('session-next'));

      expect(stored()['a']).toMatchObject({ text: 'keep me' });
    });

    it('offers each finished item a line on the summary, filled in, and saves an edit or a clear', () => {
      startSession();
      fireEvent.click(screen.getByTestId('session-next'));
      timeUp();
      typeNote('b note');
      fireEvent.click(screen.getByTestId('session-next'));
      expect(phase()).toBe('summary');

      const inputs = screen.getAllByTestId('session-summary-note');
      expect(inputs).toHaveLength(2);
      expect(inputs[0]).toHaveValue('');
      expect(inputs[1]).toHaveValue('b note');

      fireEvent.change(inputs[0]!, { target: { value: 'a note' } });
      fireEvent.click(screen.getAllByTestId('session-summary-save')[0]!);
      expect(stored()['a']).toMatchObject({ text: 'a note', label: OPENING });
      expect(screen.getAllByTestId('session-summary-status')[0]).toHaveTextContent(
        strings.session.noteSaved(OPENING),
      );

      fireEvent.change(inputs[1]!, { target: { value: '' } });
      fireEvent.click(screen.getAllByTestId('session-summary-save')[1]!);
      expect(stored()['b']).toMatchObject({ text: '' });
    });
  });
});
