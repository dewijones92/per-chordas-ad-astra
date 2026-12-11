import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';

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
import { saves } from '../src/sync/saves.ts';

type Patch = Parameters<MetronomeApi['update']>[0];

function Edit({ patch }: { patch: Patch }) {
  const m = useMetronome();
  return (
    <button
      type="button"
      data-testid="edit"
      onClick={() => {
        m.update(patch);
      }}
    >
      edit
    </button>
  );
}

const edit = async (patch: Patch) => {
  render(
    <MetronomeProvider>
      <Edit patch={patch} />
    </MetronomeProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  fireEvent.click(screen.getByTestId('edit'));
  await act(async () => {
    vi.advanceTimersByTime(1500);
    await Promise.resolve();
  });
};

describe('the metronome settings push', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    putMetronome.mockReset();
    putMetronome.mockResolvedValue(null);
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows a settings change the schema refuses as a failed save, not only in the console', async () => {
    await edit({ beatsPerBar: 99 });

    expect(putMetronome).not.toHaveBeenCalled();
    expect(saves.getSnapshot().lastError).toMatch(/^Could not save metronome:/);
  });

  it('sends a valid change, and clears the refusal once one is saved', async () => {
    await edit({ beatsPerBar: 3 });

    expect(putMetronome).toHaveBeenCalledTimes(1);
    await act(async () => {
      await saves.track('metronome', Promise.resolve(1));
    });
    expect(saves.getSnapshot().lastError).toBeNull();
  });
});
