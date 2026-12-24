import { Piece, versionOf } from '@pcaa/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TargetTempoField } from '../src/piece/DraftFields.tsx';
import { strings } from '../src/strings.ts';

const piece = Piece.parse({
  id: 'etude',
  title: 'Etude',
  targetBpm: 100,
  createdAt: '2026-10-07T12:00:00.000Z',
  updatedAt: '2026-10-07T12:00:00.000Z',
});

const DRAFT_PAUSE_MS = 900;
const from = (bpm: number) => ({ targetBpm: [versionOf(bpm)] });

type PatchMock = (patch: unknown, keepalive?: boolean) => Promise<void>;

const settle = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
};

describe('the piece target tempo field', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const mount = () => {
    const onPatch = vi.fn<PatchMock>(() => Promise.resolve());
    render(<TargetTempoField piece={piece} onPatch={onPatch} />);
    return onPatch;
  };
  const type = async (value: string) => {
    fireEvent.change(screen.getByTestId('target-bpm'), { target: { value } });
    await settle(DRAFT_PAUSE_MS);
  };

  it.each(['500', '15', '19', '401', '0', '-5'])(
    'says the tempo is out of range, and saves nothing, for %s',
    async (value) => {
      const onPatch = mount();

      await type(value);

      expect(onPatch).not.toHaveBeenCalled();
      expect(screen.getByTestId('target-bpm-status')).toHaveTextContent(strings.piece.tempoInvalid);
    },
  );

  it('saves a tempo in range with no message, and rounds a fraction', async () => {
    const onPatch = mount();

    await type('87.6');

    expect(onPatch).toHaveBeenCalledWith({ targetBpm: 88, basedOn: from(100) }, false);
    expect(screen.queryByTestId('target-bpm-status')).toBeNull();
  });

  it('takes the limits 20 and 400 as they are', async () => {
    const onPatch = mount();

    await type('20');
    await type('400');

    expect(onPatch).toHaveBeenNthCalledWith(1, { targetBpm: 20, basedOn: from(100) }, false);
    expect(onPatch).toHaveBeenNthCalledWith(2, { targetBpm: 400, basedOn: from(20) }, false);
  });

  it('clears the target when the box is emptied', async () => {
    const onPatch = mount();

    await type('');

    expect(onPatch).toHaveBeenCalledWith({ targetBpm: null, basedOn: from(100) }, false);
    expect(screen.queryByTestId('target-bpm-status')).toBeNull();
  });

  it('takes the message away as soon as the tempo is edited, and for good once it is valid', async () => {
    const onPatch = mount();
    await type('500');
    expect(screen.getByTestId('target-bpm-status')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('target-bpm'), { target: { value: '12' } });
    expect(screen.queryByTestId('target-bpm-status')).toBeNull();
    await settle(DRAFT_PAUSE_MS);
    expect(screen.getByTestId('target-bpm-status')).toBeInTheDocument();

    await type('120');
    expect(screen.queryByTestId('target-bpm-status')).toBeNull();
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({ targetBpm: 120, basedOn: from(100) }, false);
  });
});
