import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bookmark, Piece } from '@pcaa/shared';
import type * as Client from '../src/api/client.ts';

const putBookmarkBest = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    putBookmarkBest: (...args: unknown[]) => putBookmarkBest(...args) as Promise<Piece>,
  },
}));

interface Held {
  owner: string;
  startBpm: number;
  targetBpm: number;
  stoppedAt: number | null;
}

const metronome = vi.hoisted(() => ({
  running: false,
  tick: null as { bpm: number } | null,
  ladder: null as Held | null,
  startError: null as string | null,
  startLadder: vi.fn(),
  dismissLadder: vi.fn(),
  toggle: vi.fn(),
  settings: {
    bpm: 100,
    beatsPerBar: 4,
    subdivision: 1,
    accentFirstBeat: true,
    trainer: { enabled: false, stepBpm: 5, everyBars: 2, maxBpm: 160 },
    sound: 'click',
    groove: 'rock',
    gap: { enabled: false, play: 2, mute: 2 },
  },
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    settings: metronome.settings,
    running: metronome.running,
    tick: metronome.tick,
    ladder: metronome.ladder,
    startError: metronome.startError,
    startLadder: metronome.startLadder,
    dismissLadder: metronome.dismissLadder,
    toggle: metronome.toggle,
  }),
}));

import { SpotControls } from '../src/piece/SpotControls.tsx';
import { readResume } from '../src/resume/resume.ts';
import { strings } from '../src/strings.ts';

const spotMark = Bookmark.parse({
  id: 'm1',
  name: 'Bars 17-32',
  score: 'etude.pdf',
  page: 2,
  y: 100,
  targetBpm: 120,
  bestBpm: 90,
});
const plainMark = Bookmark.parse({ id: 'm2', name: 'Coda', score: 'etude.pdf', page: 3, y: 10 });
const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  bookmarks: [spotMark, plainMark],
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const spotControls = (mark: Bookmark = spotMark, onPiece = vi.fn()) => (
  <SpotControls piece={piece} mark={mark} tempo={100} onJump={vi.fn()} onPiece={onPiece} />
);
const mount = (mark: Bookmark = spotMark, onPiece = vi.fn()) =>
  render(spotControls(mark, onPiece));

const stoppedAt = (bpm: number, owner = 'etude/m1'): Held => ({
  owner,
  startBpm: 80,
  targetBpm: 120,
  stoppedAt: bpm,
});

describe('🪜 the tempo ladder on a hard spot', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    putBookmarkBest.mockReset();
    metronome.startLadder.mockReset();
    metronome.dismissLadder.mockReset();
    metronome.toggle.mockReset();
    metronome.running = false;
    metronome.tick = null;
    metronome.ladder = null;
    metronome.startError = null;
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is offered on a hard spot and not on a plain bookmark', () => {
    mount(plainMark);
    expect(screen.queryByTestId('spot-ladder')).not.toBeInTheDocument();
  });

  it('starts from ten under the best, up to the target, on the trainer’s step and bars', () => {
    mount();

    const button = screen.getByTestId('spot-ladder');
    expect(button).toHaveTextContent(strings.piece.ladder);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);

    expect(metronome.startLadder).toHaveBeenCalledTimes(1);
    expect(metronome.startLadder).toHaveBeenCalledWith(
      'etude/m1',
      expect.objectContaining({
        bpm: 80,
        beatsPerBar: 4,
        trainer: { enabled: true, stepBpm: 5, everyBars: 2, maxBpm: 120 },
      }),
    );
    expect(putBookmarkBest).not.toHaveBeenCalled();
  });

  it('shows the tempo it has reached while it climbs, and stops with the same button', () => {
    metronome.running = true;
    metronome.tick = { bpm: 95 };
    metronome.ladder = { owner: 'etude/m1', startBpm: 80, targetBpm: 120, stoppedAt: null };
    mount();

    const button = screen.getByTestId('spot-ladder');
    expect(button).toHaveTextContent(strings.piece.ladderStop);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    const now = screen.getByTestId('spot-ladder-now');
    expect(now).toHaveTextContent(strings.piece.ladderNow(95, 120));
    expect(now).toHaveAttribute('data-bpm', '95');

    fireEvent.click(button);

    expect(metronome.toggle).toHaveBeenCalledTimes(1);
    expect(metronome.startLadder).not.toHaveBeenCalled();
    expect(putBookmarkBest).not.toHaveBeenCalled();
  });

  it('says it is holding once it is at the target', () => {
    metronome.running = true;
    metronome.tick = { bpm: 120 };
    metronome.ladder = { owner: 'etude/m1', startBpm: 80, targetBpm: 120, stoppedAt: null };
    mount();

    expect(screen.getByTestId('spot-ladder-now')).toHaveTextContent(
      strings.piece.ladderHolding(120),
    );
  });

  it('is not shown as running on a spot that is not the one climbing, and starting there takes over', () => {
    metronome.running = true;
    metronome.tick = { bpm: 95 };
    metronome.ladder = { owner: 'etude/other', startBpm: 80, targetBpm: 120, stoppedAt: null };
    mount();

    const button = screen.getByTestId('spot-ladder');
    expect(button).toHaveTextContent(strings.piece.ladder);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('spot-ladder-now')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(metronome.startLadder).toHaveBeenCalledWith('etude/m1', expect.anything());
  });

  it('offers to record the tempo it stopped at when that beats the best, and records nothing by itself', () => {
    metronome.ladder = stoppedAt(105);
    mount();

    const record = screen.getByTestId('spot-ladder-record');
    expect(record).toHaveTextContent(strings.piece.ladderRecord(105));
    expect(putBookmarkBest).not.toHaveBeenCalled();
    expect(screen.queryByTestId('spot-status')).not.toBeInTheDocument();
  });

  it('records it through the best-tempo route with a saving state, then a result, and lets the offer go', async () => {
    metronome.ladder = stoppedAt(105);
    let finish: (next: Piece) => void = () => undefined;
    putBookmarkBest.mockReturnValue(
      new Promise<Piece>((resolve) => {
        finish = resolve;
      }),
    );
    const onPiece = vi.fn();
    mount(spotMark, onPiece);

    fireEvent.click(screen.getByTestId('spot-ladder-record'));

    expect(putBookmarkBest).toHaveBeenCalledWith('etude', 'm1', 105);
    expect(screen.getByTestId('spot-status')).toHaveTextContent(
      strings.piece.spotSaving(spotMark.name),
    );
    expect(metronome.dismissLadder).not.toHaveBeenCalled();

    finish(piece);

    expect(await screen.findByText(strings.piece.spotSaved(spotMark.name))).toBeInTheDocument();
    expect(onPiece).toHaveBeenCalledWith(piece);
    expect(metronome.dismissLadder).toHaveBeenCalledTimes(1);
    expect(Object.keys(readResume().bitsTried)).toHaveLength(1);
  });

  it('says so when the save fails, keeps the offer for another try and does not mark the spot as tried', async () => {
    metronome.ladder = stoppedAt(105);
    putBookmarkBest.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mount();

    fireEvent.click(screen.getByTestId('spot-ladder-record'));

    expect(
      await screen.findByText(strings.piece.spotFailed(spotMark.name, 'boom')),
    ).toBeInTheDocument();
    expect(metronome.dismissLadder).not.toHaveBeenCalled();
    expect(screen.getByTestId('spot-ladder-record')).toBeInTheDocument();
    expect(readResume().bitsTried).toEqual({});
  });

  it('does not offer a tempo that is not faster than the best, and says where it stopped', () => {
    metronome.ladder = stoppedAt(85);
    mount();

    expect(screen.queryByTestId('spot-ladder-record')).not.toBeInTheDocument();
    expect(screen.getByTestId('spot-ladder-stopped')).toHaveTextContent(
      strings.piece.ladderStopped(85, 90),
    );
    expect(putBookmarkBest).not.toHaveBeenCalled();
  });

  it('keeps the offer on the spot whose ladder it was', () => {
    metronome.ladder = stoppedAt(105, 'etude/other');
    mount();

    expect(screen.queryByTestId('spot-ladder-record')).not.toBeInTheDocument();
    expect(screen.queryByTestId('spot-ladder-stopped')).not.toBeInTheDocument();
  });

  it('shows one red line, from the spot’s own start, when the sound cannot start', () => {
    metronome.startError = 'The audio device is busy';
    mount();
    expect(screen.queryByTestId('spot-ladder-error')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('spot-ladder'));

    const line = screen.getByTestId('spot-ladder-error');
    expect(line).toHaveTextContent(strings.metronome.startFailed('The audio device is busy'));
    expect(line).toHaveAttribute('role', 'alert');
    expect(line).toHaveClass('error');
    expect(screen.getAllByTestId('spot-ladder-error')).toHaveLength(1);
  });

  it('shows no line on a spot that did not ask for the sound', () => {
    metronome.startError = 'The audio device is busy';
    mount();

    expect(screen.queryByTestId('spot-ladder-error')).not.toBeInTheDocument();
  });

  it('shows no line once the error is cleared by the next start attempt', () => {
    metronome.startError = 'The audio device is busy';
    const view = mount();
    fireEvent.click(screen.getByTestId('spot-ladder'));
    expect(screen.getByTestId('spot-ladder-error')).toBeInTheDocument();

    metronome.startError = null;
    view.rerender(spotControls());

    expect(screen.queryByTestId('spot-ladder-error')).not.toBeInTheDocument();
  });
});
