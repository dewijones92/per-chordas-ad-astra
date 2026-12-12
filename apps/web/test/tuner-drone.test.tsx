import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { midiToHz, TUNINGS } from '../src/tuner/notes.ts';
import { strings, tips } from '../src/strings.ts';

const tuner = vi.hoisted(() => ({
  listening: false,
  start: vi.fn(),
  stop: vi.fn(),
}));
const setDrone = vi.hoisted(() => vi.fn());

vi.mock('../src/tuner/use-tuner.ts', () => ({
  useTuner: () => ({
    listening: tuner.listening,
    hz: null,
    clarity: 0,
    error: null,
    start: tuner.start,
    stop: tuner.stop,
  }),
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({ setDrone }),
}));

import { TunerPanel } from '../src/tuner/TunerPanel.tsx';

const buttons = () => screen.getAllByTestId('tuner-string');
const button = (note: string) => {
  const found = buttons().find((b) => b.getAttribute('data-note') === note);
  if (!found) throw new Error(`no string button for ${note}`);
  return found;
};
const lastHeld = () => setDrone.mock.lastCall?.[0] as number | null | undefined;

describe('the tuner’s string buttons hold a pitch', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    tuner.listening = false;
    tuner.start.mockReset();
    tuner.stop.mockReset();
    setDrone.mockReset();
    setDrone.mockResolvedValue(undefined);
  });

  it('shows each string of the tuning as a button that starts out released', () => {
    render(<TunerPanel />);

    expect(buttons().map((b) => b.textContent)).toEqual(['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
    for (const b of buttons()) {
      expect(b.tagName).toBe('BUTTON');
      expect(b).toHaveAttribute('aria-pressed', 'false');
    }
    expect(button('A2')).toHaveAttribute('title', tips.tuner.drone('A2'));
    expect(setDrone).not.toHaveBeenCalledWith(expect.any(Number));
  });

  it('holds the tapped string’s pitch and shows it pressed, and a second tap releases it', () => {
    render(<TunerPanel />);

    fireEvent.click(button('E2'));
    expect(button('E2')).toHaveAttribute('aria-pressed', 'true');
    expect(lastHeld()).toBeCloseTo(midiToHz(40, 440), 9);

    fireEvent.click(button('E2'));
    expect(button('E2')).toHaveAttribute('aria-pressed', 'false');
    expect(lastHeld()).toBeNull();
  });

  it('switches to another string, releasing the first', () => {
    render(<TunerPanel />);

    fireEvent.click(button('E2'));
    fireEvent.click(button('A2'));

    expect(button('E2')).toHaveAttribute('aria-pressed', 'false');
    expect(button('A2')).toHaveAttribute('aria-pressed', 'true');
    expect(lastHeld()).toBeCloseTo(110, 9);
  });

  it('holds the pitch the A4 reference gives, and follows it when it is changed', () => {
    render(<TunerPanel />);

    fireEvent.change(screen.getByTestId('tuner-a4'), { target: { value: '432' } });
    fireEvent.click(button('A2'));
    expect(lastHeld()).toBeCloseTo(108, 9);

    fireEvent.change(screen.getByTestId('tuner-a4'), { target: { value: '442' } });
    expect(lastHeld()).toBeCloseTo(110.5, 9);
    expect(button('A2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('holds the string of the tuning chosen, and lets go when the tuning changes', () => {
    render(<TunerPanel />);
    const dropD = TUNINGS.find((t) => t.id === 'drop-d');

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'drop-d' } });
    fireEvent.click(buttons()[0] as HTMLElement);
    expect(lastHeld()).toBeCloseTo(midiToHz(dropD?.strings[0] ?? 0, 440), 9);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'standard' } });
    expect(lastHeld()).toBeNull();
    for (const b of buttons()) expect(b).toHaveAttribute('aria-pressed', 'false');
  });

  it('stops the tuner listening when a drone starts, and does not start it again by itself', () => {
    tuner.listening = true;
    render(<TunerPanel />);

    fireEvent.click(button('E2'));
    expect(tuner.stop).toHaveBeenCalledTimes(1);
    expect(tuner.start).not.toHaveBeenCalled();

    fireEvent.click(button('E2'));
    expect(tuner.stop).toHaveBeenCalledTimes(1);
    expect(tuner.start).not.toHaveBeenCalled();
  });

  it('lets go of the drone when the tuner starts listening, so the needle does not follow it', () => {
    render(<TunerPanel />);
    fireEvent.click(button('E2'));
    expect(lastHeld()).toBeCloseTo(midiToHz(40, 440), 9);

    fireEvent.click(screen.getByTestId('tuner-toggle'));

    expect(tuner.start).toHaveBeenCalledTimes(1);
    expect(lastHeld()).toBeNull();
    expect(button('E2')).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the note could not play and lets the button go when the sound cannot start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setDrone.mockImplementation((hz: number | null) =>
      hz === null ? Promise.resolve() : Promise.reject(new Error('audio blocked')),
    );
    render(<TunerPanel />);

    fireEvent.click(button('A2'));

    expect(await screen.findByTestId('tuner-drone-error')).toHaveTextContent(
      strings.tuner.droneFailed('audio blocked'),
    );
    expect(button('A2')).toHaveAttribute('aria-pressed', 'false');

    setDrone.mockResolvedValue(undefined);
    fireEvent.click(button('A2'));
    expect(screen.queryByTestId('tuner-drone-error')).toBeNull();
  });

  it('leaves a tuner that is not listening alone', () => {
    render(<TunerPanel />);
    fireEvent.click(button('E2'));
    expect(tuner.stop).not.toHaveBeenCalled();
  });

  it('stops the drone when the tuner page is left', () => {
    const { unmount } = render(<TunerPanel />);
    fireEvent.click(button('G3'));
    expect(lastHeld()).toBeCloseTo(midiToHz(55, 440), 9);

    unmount();

    expect(lastHeld()).toBeNull();
  });
});
