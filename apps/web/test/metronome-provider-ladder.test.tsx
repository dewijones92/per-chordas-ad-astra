import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { installFakeAudio, type FakeAudio } from './fake-audio.ts';

const putMetronome = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    getSettings: vi.fn(() => Promise.resolve(null)),
    putMetronome,
  },
}));

import {
  MetronomeProvider,
  useMetronome,
  type MetronomeApi,
} from '../src/metronome/MetronomeProvider.tsx';
import { defaultSettings } from '../src/metronome/scheduler.ts';

const NOW = 10;
const SAVED_KEY = 'pcaa.metronome.v2';

const climb = () => ({
  ...defaultSettings(),
  bpm: 60,
  beatsPerBar: 1,
  trainer: { enabled: true, stepBpm: 10, everyBars: 1, maxBpm: 100 },
});

describe('a tempo ladder on the app-wide metronome', () => {
  let audio: FakeAudio;
  let metronome: MetronomeApi;
  let info: MockInstance<typeof console.info>;

  function Probe() {
    metronome = useMetronome();
    return null;
  }

  const mount = async () => {
    render(
      <MetronomeProvider>
        <Probe />
      </MetronomeProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
  };
  const startedAt = () =>
    info.mock.calls
      .filter((call) => call[0] === 'dewidebug metronome start')
      .map((call) => (call[1] as { bpm: number; trainer: boolean }).bpm);
  const startLadder = async () => {
    await act(async () => {
      metronome.startLadder('etude/m1', climb());
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(metronome.running).toBe(true);
    });
  };
  const playUntil = (seconds: number) => {
    act(() => {
      audio.clock.now = NOW + seconds;
      audio.handle.pump?.();
    });
  };

  beforeEach(() => {
    audio = installFakeAudio(NOW);
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    putMetronome.mockReset();
    putMetronome.mockResolvedValue(null);
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('runs at its own start tempo, shows who owns it, and leaves the saved settings alone', async () => {
    await mount();
    const saved = localStorage.getItem(SAVED_KEY);
    const savedBpm = metronome.settings.bpm;

    await startLadder();

    expect(startedAt()).toEqual([60]);
    expect(metronome.ladder).toEqual({
      owner: 'etude/m1',
      startBpm: 60,
      targetBpm: 100,
      stoppedAt: null,
    });
    expect(metronome.settings.bpm).toBe(savedBpm);
    expect(localStorage.getItem(SAVED_KEY)).toBe(saved);
    expect(putMetronome).not.toHaveBeenCalled();
  });

  it('keeps climbing on the ladder’s settings, not the saved ones, when the saved ones are retuned', async () => {
    await mount();
    await startLadder();

    act(() => {
      metronome.update({ beatsPerBar: 3 });
    });
    playUntil(10);
    act(() => {
      metronome.toggle();
    });

    expect(metronome.ladder?.stoppedAt).toBe(100);
  });

  it('remembers the tempo it had reached when it is stopped, and that is all it does', async () => {
    await mount();
    await startLadder();

    playUntil(1.5);
    act(() => {
      metronome.toggle();
    });

    expect(metronome.running).toBe(false);
    expect(metronome.ladder).toEqual({
      owner: 'etude/m1',
      startBpm: 60,
      targetBpm: 100,
      stoppedAt: 70,
    });
    expect(putMetronome).not.toHaveBeenCalled();
  });

  it('remembers the target when it was stopped while holding there', async () => {
    await mount();
    await startLadder();

    playUntil(10);
    act(() => {
      metronome.toggle();
    });

    expect(metronome.ladder?.stoppedAt).toBe(100);
  });

  it('remembers the start tempo when it is stopped before a tick has sounded', async () => {
    await mount();
    await startLadder();

    act(() => {
      metronome.toggle();
    });

    expect(metronome.ladder?.stoppedAt).toBe(60);
  });

  it('is dismissed on request, and a plain start afterwards runs the saved settings with no ladder', async () => {
    await mount();
    await startLadder();
    playUntil(1.5);
    act(() => {
      metronome.toggle();
    });
    expect(metronome.ladder?.stoppedAt).toBe(70);

    await act(async () => {
      metronome.toggle();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(metronome.running).toBe(true);
    });

    expect(metronome.ladder).toBeNull();
    expect(startedAt()).toEqual([60, 80]);

    act(() => {
      metronome.toggle();
    });
    expect(metronome.ladder).toBeNull();
  });

  it('can be dismissed without starting anything', async () => {
    await mount();
    await startLadder();
    act(() => {
      metronome.toggle();
    });

    act(() => {
      metronome.dismissLadder();
    });

    expect(metronome.ladder).toBeNull();
    expect(metronome.running).toBe(false);
  });

  it('is replaced, not stacked, when another ladder starts while one is running', async () => {
    await mount();
    await startLadder();

    await act(async () => {
      metronome.startLadder('etude/m2', { ...climb(), bpm: 40 });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(metronome.ladder?.owner).toBe('etude/m2');
    });

    expect(startedAt()).toEqual([60, 40]);
    expect(metronome.ladder).toEqual({
      owner: 'etude/m2',
      startBpm: 40,
      targetBpm: 100,
      stoppedAt: null,
    });
    expect(metronome.running).toBe(true);
  });
});
