import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import type { HardBits, NewPracticeSession, Piece } from '@pcaa/shared';

const addSessionMock = vi.fn((session: NewPracticeSession, _keepalive?: boolean) =>
  Promise.resolve({ id: 'sess-1', ...session }),
);

const waltzBytes = new TextEncoder().encode(makeMusicXml(PIANO_WALTZ));

const piece: Piece = {
  id: 'waltz' as Piece['id'],
  title: 'Waltz',
  artist: '',
  tags: [],
  notes: '',
  targetBpm: null,
  pinned: false,
  scores: [{ file: 'score.pdf' as Piece['scores'][number]['file'], name: 'Score' }],
  tracks: [],
  music: [
    {
      file: 'waltz.musicxml' as Piece['music'][number]['file'],
      name: 'Waltz',
      transpose: 0,
    },
  ],
  bookmarks: [],
  createdAt: '2026-10-07T10:00:00.000Z',
  updatedAt: '2026-10-07T10:00:00.000Z',
};

vi.mock('../src/api/client.ts', () => ({
  api: {
    getPiece: vi.fn(() => Promise.resolve(piece)),
    listSessions: vi.fn(() => Promise.resolve([])),
    getSetlists: vi.fn(() => Promise.resolve({ setlists: [] })),
    getHardBits: vi.fn(() => Promise.resolve({ files: {} })),
    getFingering: vi.fn(() => Promise.resolve({ files: {} })),
    getHands: vi.fn(() => Promise.resolve({ files: {} })),
    getLoops: vi.fn(() => Promise.resolve({ tracks: {} })),
    getAnnotations: vi.fn(() =>
      Promise.resolve({ version: 1, pages: {}, turns: {}, importedPdf: false }),
    ),
    fileUrl: (_id: string, file: string) => `/api/pieces/waltz/files/${file}`,
    readFile: vi.fn(() => Promise.resolve(waltzBytes)),
    resolveFileUrl: (_id: string, file: string) =>
      Promise.resolve(`/api/pieces/waltz/files/${file}`),
    addSession: (session: NewPracticeSession, keepalive?: boolean) =>
      addSessionMock(session, keepalive),
    syncStatus: vi.fn(() =>
      Promise.resolve({
        phase: 'clean',
        pendingChanges: 0,
        unpushedCommits: 0,
        lastCommitAt: null,
        lastPushAt: null,
        lastError: null,
        nextRetryAt: null,
      }),
    ),
  },
  IS_STATIC_MODE: false,
  useFileUrl: (id: string | null, file: string | null) =>
    id && file ? `/api/pieces/${id}/files/${file}` : null,
  checkAuthResponse: vi.fn(),
  AuthExpiredError: class AuthExpiredError extends Error {},
}));

vi.mock('../src/score/ScoreViewer.tsx', () => ({
  ScoreViewer: () => <div data-testid="mock-score-viewer" />,
}));

vi.mock('../src/music/Notation.tsx', () => ({
  DRAW_MIN_ZOOM: 1.5,
  Notation: () => <div data-testid="mock-notation" />,
}));

vi.mock('../src/music/player.ts', () => ({
  PianoPlayer: class FakePlayer {
    playing = false;
    active = false;
    starting = false;
    speed = 1;
    private pos = 0;
    constructor(
      _perf: unknown,
      private readonly onEvent: (e: { kind: 'state'; playing: boolean }) => void,
    ) {}
    position() {
      return this.pos;
    }
    audioTime() {
      return 0;
    }
    play() {
      this.playing = true;
      this.active = true;
      this.onEvent({ kind: 'state', playing: true });
      return Promise.resolve();
    }
    pause() {
      this.playing = false;
      this.active = false;
      this.onEvent({ kind: 'state', playing: false });
    }
    seek(t: number) {
      this.pos = t;
    }
    setSpeed = vi.fn();
    setTranspose = vi.fn();
    setLoop = vi.fn();
    setRamp = vi.fn();
    setCountIn = vi.fn();
    setClick = vi.fn();
    setClickGap = vi.fn();
    setInclude = vi.fn();
    setNotes = vi.fn();
    setSound = vi.fn();
    setPassListener = vi.fn();
    setWrapPlanner = vi.fn();
    speedNow() {
      return this.speed;
    }
    setLimit = vi.fn();
    setWrapListener = vi.fn();
    pauseAt = vi.fn();
    running() {
      return this.playing;
    }
    noteOn = vi.fn();
    noteOff = vi.fn();
    setSustain = vi.fn();
    setLiveSound = vi.fn();
    allNotesOff = vi.fn();
    dispose() {
      this.playing = false;
      this.active = false;
    }
  },
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    running: false,
    tick: null,
    played: 0,
    settings: {
      bpm: 100,
      beats: 4,
      subdivision: 1,
      accentFirst: true,
      sound: 'click',
      groove: 'rock',
      trainer: { enabled: false, stepBpm: 5, everyBars: 4, targetBpm: 120 },
      gap: { enabled: false, play: 2, mute: 2 },
    },
    toggle: vi.fn(),
    setBpm: vi.fn(),
    update: vi.fn(),
  }),
  useSpaceForMetronome: vi.fn(),
}));

import { api } from '../src/api/client.ts';
import { PiecePage } from '../src/piece/PiecePage.tsx';
import { rememberPieceView, savedPieceView } from '../src/resume/resume.ts';
import { followDevice } from '../src/ui/layout.ts';
import { fakeScreen, type FakeScreen } from './support/screen.ts';

describe('PiecePage with Play-along', () => {
  afterEach(() => {
    addSessionMock.mockClear();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const clock = { now: Date.parse('2026-11-29T10:00:00.000Z') };

  async function openWaltz() {
    clock.now = Date.parse('2026-11-29T10:00:00.000Z');
    vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/files/waltz.musicxml')) {
          return Promise.resolve(new Response(waltzBytes, { status: 200 }));
        }
        return Promise.resolve(new Response('{}', { status: 200 }));
      }),
    );

    const rendered = render(<PiecePage id="waltz" />);
    await waitFor(
      () => {
        expect(rendered.getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );
    return rendered;
  }

  it('keeps the minutes of a play-along session whose save failed, and sends them again once', async () => {
    addSessionMock.mockRejectedValueOnce(new Error('offline'));
    const { getByTestId, container, unmount } = await openWaltz();
    fireEvent.click(
      container.querySelector<HTMLButtonElement>('[data-piece-view="notes"]') as HTMLElement,
    );
    await waitFor(
      () => {
        expect(getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );

    fireEvent.click(getByTestId('playalong-play'));
    clock.now += 65_000;
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(addSessionMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(addSessionMock).toHaveBeenCalledTimes(2);
    expect(addSessionMock.mock.calls[1]?.[0]).toEqual(addSessionMock.mock.calls[0]?.[0]);
    expect(addSessionMock.mock.calls[1]?.[0]).toMatchObject({ pieceId: 'waltz', durationSec: 65 });

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    act(() => {
      unmount();
    });
    expect(addSessionMock).toHaveBeenCalledTimes(2);
  });

  it('logs ONE combined practice session when switching Notes -> Score -> Both -> Notes', async () => {
    const { getByTestId, container, unmount } = await openWaltz();

    const viewBtn = (mode: string) =>
      container.querySelector<HTMLButtonElement>(`[data-piece-view="${mode}"]`)!;

    fireEvent.click(viewBtn('notes'));
    await waitFor(
      () => {
        expect(getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );

    fireEvent.click(getByTestId('playalong-play'));
    clock.now += 65_000;
    fireEvent.click(viewBtn('score'));
    expect(addSessionMock).not.toHaveBeenCalled();

    clock.now += 5_000;
    fireEvent.click(viewBtn('split'));
    await waitFor(
      () => {
        expect(getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );

    fireEvent.click(getByTestId('playalong-play'));
    clock.now += 65_000;
    fireEvent.click(viewBtn('notes'));
    expect(addSessionMock).not.toHaveBeenCalled();

    act(() => {
      unmount();
    });

    expect(addSessionMock).toHaveBeenCalledTimes(1);
    expect(addSessionMock.mock.calls[0]?.[0]).toMatchObject({
      pieceId: 'waltz',
      durationSec: 130,
    });
  });

  it('loops the bars a hard bit names when its saved place now points at others', async () => {
    const moved: HardBits = {
      files: {
        'waltz.musicxml': [
          { id: 'b1', name: 'Last bar', from: 1, to: 1, fromBar: 3, toBar: 3, bestSpeed: 0.6 },
        ],
      },
    };
    vi.mocked(api.getHardBits).mockResolvedValueOnce(moved);
    const { getByTestId, findByRole } = await openWaltz();

    fireEvent.click(await findByRole('button', { name: 'Last bar' }));

    expect(getByTestId('playalong-loop')).toHaveTextContent('Bars 3–3');
  });

  describe('on a small screen', () => {
    const PHONE: FakeScreen = { width: 390, height: 844, coarse: true };
    const PHONE_ON_ITS_SIDE: FakeScreen = { width: 844, height: 390, coarse: true };
    const TABLET: FakeScreen = { width: 820, height: 1180, coarse: true };
    let unfollow: () => void = () => undefined;

    afterEach(() => {
      unfollow();
    });

    async function openOn(first: FakeScreen) {
      const turnTo = fakeScreen(first);
      unfollow = followDevice();
      const page = await openWaltz();
      return {
        ...page,
        tools: page.getByTestId('piece-tools'),
        toolsButton: page.getByTestId('piece-tools-button'),
        views: () =>
          [...page.container.querySelectorAll<HTMLElement>('[data-piece-view]')].map(
            (button) =>
              `${button.dataset['pieceView'] ?? ''}${button.getAttribute('aria-pressed') === 'true' ? ' on' : ''}`,
          ),
        turnTo: (next: FakeScreen) => {
          act(() => {
            turnTo(next);
          });
        },
      };
    }

    it('shows Notes on a phone for a piece kept on Both, and leaves Both kept for the laptop', async () => {
      rememberPieceView('waltz', 'split', 'waltz.musicxml');
      const { container, views, turnTo } = await openOn(PHONE);
      expect(views()).toEqual(['score', 'notes on']);
      fireEvent.click(container.querySelector('[data-piece-view="score"]')!);
      expect(views()).toEqual(['score on', 'notes']);
      expect(savedPieceView('waltz')?.mode).toBe('split');
      fireEvent.click(container.querySelector('[data-piece-view="notes"]')!);
      expect(savedPieceView('waltz')?.mode).toBe('split');
      turnTo(TABLET);
      expect(views()).toEqual(expect.arrayContaining([expect.stringContaining('split')]));
    });

    it('keeps the tools shut and out of reach of the keyboard until they are asked for', async () => {
      const { tools, toolsButton } = await openOn(PHONE);
      expect(tools).toHaveAttribute('inert');
      fireEvent.click(toolsButton);
      expect(tools).not.toHaveAttribute('inert');
      expect(toolsButton).toHaveAttribute('aria-expanded', 'true');
      const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      act(() => {
        document.body.dispatchEvent(esc);
      });
      expect(esc.defaultPrevented).toBe(true);
      expect(tools).toHaveAttribute('inert');
    });

    it('closes the tools at the back gesture of the phone', async () => {
      const made: { onclose: (() => void) | null; destroy: () => void }[] = [];
      vi.stubGlobal(
        'CloseWatcher',
        class {
          onclose: (() => void) | null = null;
          destroy = vi.fn();
          constructor() {
            made.push(this);
          }
        },
      );
      const { tools, toolsButton } = await openOn(PHONE);
      expect(made).toHaveLength(0);
      fireEvent.click(toolsButton);
      const watcher = made.at(-1);
      act(() => {
        watcher?.onclose?.();
      });
      expect(tools).toHaveAttribute('inert');
      expect(watcher?.destroy).toHaveBeenCalled();
    });

    it('plays on, and keeps a half-typed text, when the tools close and the device turns', async () => {
      const { getByTestId, tools, toolsButton, turnTo } = await openOn(PHONE);
      fireEvent.click(getByTestId('playalong-play'));
      expect(getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(toolsButton);
      fireEvent.click(getByTestId('piece-source-add'));
      const typed = tools.querySelector<HTMLInputElement>('[data-testid="source-form"] input')!;
      fireEvent.change(typed, { target: { value: 'https://imslp.org/half' } });
      fireEvent.click(getByTestId('piece-tools-close'));
      for (const next of [PHONE_ON_ITS_SIDE, TABLET, { width: 1440, height: 900 }, PHONE])
        turnTo(next);
      expect(getByTestId('playalong-play')).toHaveAttribute('aria-pressed', 'true');
      expect(getByTestId('piece-tools')).toBe(tools);
      expect(tools.contains(typed)).toBe(true);
      expect(typed.value).toBe('https://imslp.org/half');
    });
  });
});
