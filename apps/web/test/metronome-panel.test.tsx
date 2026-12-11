import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/metronome/scheduler.ts';

const update = vi.hoisted(() => vi.fn());

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    settings: { ...defaultSettings(), trainer: { ...defaultSettings().trainer, enabled: true } },
    update,
    setBpm: vi.fn(),
    running: false,
    tick: null,
    played: 0,
    toggle: vi.fn(),
    tap: vi.fn(),
    unlockAudio: vi.fn(),
    chime: vi.fn(),
  }),
}));

import { MetronomePanel } from '../src/metronome/MetronomePanel.tsx';
import { units } from '../src/strings.ts';

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, text: string) => {
  fireEvent.change(field(label), { target: { value: text } });
};
const trainerOf = () => {
  const call = update.mock.lastCall?.[0] as { trainer?: Record<string, unknown> } | undefined;
  return call?.trainer;
};

describe('the speed trainer fields on the metronome panel', () => {
  beforeEach(() => {
    update.mockClear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    render(<MetronomePanel />);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pull a typed step into the schema’s limits instead of saving something it would refuse', () => {
    type(units.plusBpm, '5000');
    expect(trainerOf()).toMatchObject({ stepBpm: 40 });
    type(units.plusBpm, '-3');
    expect(trainerOf()).toMatchObject({ stepBpm: 1 });
    type(units.plusBpm, '12');
    expect(trainerOf()).toMatchObject({ stepBpm: 12, everyBars: 4, maxBpm: 160, enabled: true });
  });

  it('pull a typed number of bars into the limits', () => {
    type(units.everyBars, '100');
    expect(trainerOf()).toMatchObject({ everyBars: 64 });
    type(units.everyBars, '0');
    expect(trainerOf()).toMatchObject({ everyBars: 1 });
  });

  it('ignore an emptied box rather than turning it into 1', () => {
    type(units.plusBpm, '');
    type(units.everyBars, '');
    type(units.upTo, '');

    expect(update).not.toHaveBeenCalled();
  });

  it('let the ceiling be typed digit by digit, and hold it to 20 to 400 bpm once the box is left', () => {
    type(units.upTo, '1');
    type(units.upTo, '15');
    expect(update).not.toHaveBeenCalled();
    expect(field(units.upTo).value).toBe('15');
    type(units.upTo, '150');
    expect(trainerOf()).toMatchObject({ maxBpm: 150 });

    update.mockClear();
    type(units.upTo, '9999');
    expect(update).not.toHaveBeenCalled();
    fireEvent.blur(field(units.upTo));
    expect(trainerOf()).toMatchObject({ maxBpm: 400 });
  });
});
