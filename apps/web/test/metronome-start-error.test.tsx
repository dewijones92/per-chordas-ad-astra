import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { installFakeAudio } from './fake-audio.ts';

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: {
    getSettings: vi.fn(() => Promise.resolve(null)),
    putMetronome: vi.fn(() => Promise.resolve(null)),
  },
}));

import { MetronomeEngine } from '../src/metronome/engine.ts';
import { MetronomePanel } from '../src/metronome/MetronomePanel.tsx';
import {
  MetronomeProvider,
  useMetronome,
  type MetronomeApi,
} from '../src/metronome/MetronomeProvider.tsx';
import { defaultSettings } from '../src/metronome/scheduler.ts';
import { strings } from '../src/strings.ts';

const WHY = 'The audio device is busy';

describe('a sound that cannot start says so, wherever Start is', () => {
  let metronome: MetronomeApi;
  let start: MockInstance<MetronomeEngine['start']>;

  function Probe() {
    metronome = useMetronome();
    return null;
  }

  const mount = async (children: React.ReactNode = <Probe />) => {
    render(<MetronomeProvider>{children}</MetronomeProvider>);
    await act(async () => {
      await Promise.resolve();
    });
  };
  const press = async () => {
    await act(async () => {
      metronome.toggle();
      await Promise.resolve();
    });
  };
  const click = async () => {
    await act(async () => {
      fireEvent.click(screen.getByTestId('metronome-toggle'));
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    installFakeAudio(10);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    start = vi.spyOn(MetronomeEngine.prototype, 'start');
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('has no error before anything is started', async () => {
    await mount();

    expect(metronome.startError).toBeNull();
  });

  it('keeps the reason the engine gave, and stays stopped, when Start cannot get the audio going', async () => {
    start.mockRejectedValue(new Error(WHY));
    await mount();

    await press();

    expect(metronome.startError).toBe(WHY);
    expect(metronome.running).toBe(false);
  });

  it('keeps the reason of something that was not an Error too', async () => {
    start.mockRejectedValue('NotAllowedError');
    await mount();

    await press();

    expect(metronome.startError).toBe('NotAllowedError');
  });

  it('clears the error when the next start works, and again on the attempt itself', async () => {
    start.mockRejectedValueOnce(new Error(WHY));
    start.mockImplementation(() => new Promise<void>(() => undefined));
    await mount();
    await press();
    expect(metronome.startError).toBe(WHY);

    await press();

    expect(metronome.startError).toBeNull();
  });

  it('clears the error once a later start has run', async () => {
    start.mockRejectedValueOnce(new Error(WHY));
    start.mockResolvedValue(undefined);
    await mount();
    await press();
    expect(metronome.startError).toBe(WHY);

    await press();
    await waitFor(() => {
      expect(metronome.running).toBe(true);
    });

    expect(metronome.startError).toBeNull();
  });

  it('says why a tempo ladder could not start, and leaves no ladder behind', async () => {
    start.mockRejectedValue(new Error(WHY));
    await mount();

    await act(async () => {
      metronome.startLadder('etude/m1', defaultSettings());
      await Promise.resolve();
    });

    expect(metronome.startError).toBe(WHY);
    expect(metronome.ladder).toBeNull();
    expect(metronome.running).toBe(false);
  });

  it('shows one red line on the metronome panel, until the next attempt', async () => {
    start.mockRejectedValueOnce(new Error(WHY));
    start.mockImplementation(() => new Promise<void>(() => undefined));
    await mount(<MetronomePanel />);
    expect(screen.queryByTestId('metronome-start-error')).not.toBeInTheDocument();

    await click();

    const line = screen.getByTestId('metronome-start-error');
    expect(line).toHaveTextContent(strings.metronome.startFailed(WHY));
    expect(line).toHaveAttribute('role', 'alert');
    expect(line).toHaveClass('error');
    expect(screen.getAllByTestId('metronome-start-error')).toHaveLength(1);

    await click();

    expect(screen.queryByTestId('metronome-start-error')).not.toBeInTheDocument();
  });

  it('shows the same line on the compact panel in the piece page’s dock', async () => {
    start.mockRejectedValue(new Error(WHY));
    await mount(<MetronomePanel compact />);

    await click();

    expect(screen.getByTestId('metronome-start-error')).toHaveTextContent(
      strings.metronome.startFailed(WHY),
    );
  });

  it('shows the line on every panel at once, from the one error the provider holds', async () => {
    start.mockRejectedValue(new Error(WHY));
    await mount(
      <>
        <MetronomePanel />
        <MetronomePanel compact />
      </>,
    );

    await act(async () => {
      fireEvent.click(screen.getAllByTestId('metronome-toggle').at(0) ?? document.body);
      await Promise.resolve();
    });

    expect(screen.getAllByTestId('metronome-start-error')).toHaveLength(2);
  });
});
