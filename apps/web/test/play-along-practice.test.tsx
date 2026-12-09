import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import type { NewPracticeSession, Piece } from '@pcaa/shared';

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

import { PiecePage } from '../src/piece/PiecePage.tsx';

describe('PiecePage play-along practice logging across view switches', () => {
  afterEach(() => {
    addSessionMock.mockClear();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('logs ONE combined practice session when switching Notes -> Score -> Both -> Notes', async () => {
    let now = Date.parse('2026-11-29T10:00:00.000Z');
    vi.spyOn(Date, 'now').mockImplementation(() => now);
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

    const { getByTestId, container, unmount } = render(<PiecePage id="waltz" />);
    await waitFor(
      () => {
        expect(getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );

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
    now += 65_000;
    fireEvent.click(viewBtn('score'));
    expect(addSessionMock).not.toHaveBeenCalled();

    now += 5_000;
    fireEvent.click(viewBtn('split'));
    await waitFor(
      () => {
        expect(getByTestId('playalong-play')).toBeTruthy();
      },
      { timeout: 5000 },
    );

    fireEvent.click(getByTestId('playalong-play'));
    now += 65_000;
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
});
