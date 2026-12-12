import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RefObject } from 'react';
import type { Tick } from '../src/metronome/scheduler.ts';

const metronome = vi.hoisted(() => ({
  running: false,
  tick: null as Tick | null,
  settings: { beatsPerBar: 4 },
}));

vi.mock('../src/metronome/MetronomeProvider.tsx', () => ({
  useMetronome: () => ({
    settings: metronome.settings,
    running: metronome.running,
    tick: metronome.tick,
  }),
}));

import { TurnByBarsControl } from '../src/piece/TurnByBarsControl.tsx';
import { readResume, rememberTurnByBars, savedTurnByBars } from '../src/resume/resume.ts';
import { PageBarsField } from '../src/score/PageBarsField.tsx';
import type { ScoreViewerHandle } from '../src/score/ScoreViewer.tsx';
import { TurnByBarsRun } from '../src/score/turn-by-bars.ts';
import { useTurnByBars } from '../src/score/use-turn-by-bars.ts';
import { strings, tips, units } from '../src/strings.ts';

const tickAt = (bar: number, beat: number): Tick => ({
  time: 0,
  bar,
  beat,
  sub: 0,
  kind: 'beat',
  bpm: 120,
});

describe('the bars field on a page', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mount = (bars: number | null = null, onSave = vi.fn(() => Promise.resolve())) => {
    render(<PageBarsField page={2} bars={bars} onSave={onSave} />);
    const input = screen.getByTestId<HTMLInputElement>('page-bars-input-2');
    return { input, onSave };
  };
  const type = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
  };

  it('is a small number field for the page, in bars, empty when none is set', () => {
    const { input } = mount();

    expect(input).toHaveValue(null);
    expect(input).toHaveAttribute('type', 'number');
    expect(input).toHaveAttribute('min', '1');
    expect(input).toHaveAttribute('max', '64');
    expect(input).toHaveAttribute('aria-label', tips.turnBars.pageBars(2));
    expect(screen.getByTestId('page-bars-2')).toHaveTextContent(units.turnBars.bars);
    expect(screen.queryByTestId('page-bars-status-2')).not.toBeInTheDocument();
  });

  it('shows the bars that are saved', () => {
    const { input } = mount(8);

    expect(input).toHaveValue(8);
  });

  it('saves nothing while it is being typed in, and saves the number when the field is left', async () => {
    const { input, onSave } = mount();

    type(input, '8');
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.blur(input);

    expect(onSave).toHaveBeenCalledWith(8);
    const status = await screen.findByTestId('page-bars-status-2');
    expect(status).toHaveTextContent(strings.turnBars.saved);
  });

  it('saves on Enter too', () => {
    const { input, onSave } = mount();

    type(input, '12');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSave).toHaveBeenCalledWith(12);
  });

  it('shows ⏳ while the save is out, then ✅', async () => {
    let finish: () => void = () => undefined;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { input } = mount(null, onSave);

    type(input, '8');
    fireEvent.blur(input);

    expect(screen.getByTestId('page-bars-status-2')).toHaveTextContent(strings.turnBars.saving);
    finish();
    await waitFor(() => {
      expect(screen.getByTestId('page-bars-status-2')).toHaveTextContent(strings.turnBars.saved);
    });
  });

  it('clears the bars when the field is emptied, and saves nothing for an empty field that had none', () => {
    const { input, onSave } = mount(8);
    type(input, '');
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledWith(null);
    cleanup();

    const none = mount(null);
    type(none.input, '');
    fireEvent.blur(none.input);
    expect(none.onSave).not.toHaveBeenCalled();
  });

  it('saves nothing when the number did not change', () => {
    const { input, onSave } = mount(8);

    type(input, '8');
    fireEvent.blur(input);
    fireEvent.blur(input);

    expect(onSave).not.toHaveBeenCalled();
  });

  it.each(['0', '65', '2.5', '-3', '1e2'])(
    'refuses %s with a message, saves nothing and puts the saved bars back',
    (text) => {
      const { input, onSave } = mount(8);

      type(input, text);
      fireEvent.blur(input);

      expect(onSave).not.toHaveBeenCalled();
      expect(screen.getByTestId('page-bars-status-2')).toHaveTextContent(strings.turnBars.invalid);
      expect(screen.getByTestId('page-bars-status-2')).toHaveClass('error');
      expect(input).toHaveValue(8);
    },
  );

  it('says why a save failed, in red, and puts the saved bars back', async () => {
    const onSave = vi.fn(() => Promise.reject(new Error('boom')));
    const { input } = mount(8, onSave);

    type(input, '16');
    fireEvent.blur(input);

    const status = await screen.findByTestId('page-bars-status-2');
    expect(status).toHaveTextContent(strings.turnBars.failed('boom'));
    expect(status).toHaveClass('error');
    expect(input).toHaveValue(8);
  });

  it('does not let a press on it start drawing or turn the page', () => {
    const outer = vi.fn();
    render(
      <div onPointerDown={outer} onClick={outer}>
        <PageBarsField page={3} bars={null} onSave={() => Promise.resolve()} />
      </div>,
    );

    fireEvent.pointerDown(screen.getByTestId('page-bars-input-3'));
    fireEvent.click(screen.getByTestId('page-bars-input-3'));

    expect(outer).not.toHaveBeenCalled();
  });
});

describe('turn by bars in the resume state', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  it('is off for a piece that never chose, and remembers each piece’s own choice', () => {
    expect(savedTurnByBars('etude')).toBe(false);

    rememberTurnByBars('etude', true);
    rememberTurnByBars('waltz', true);
    rememberTurnByBars('waltz', false);

    expect(savedTurnByBars('etude')).toBe(true);
    expect(savedTurnByBars('waltz')).toBe(false);
    expect(savedTurnByBars('jig')).toBe(false);
    expect(readResume().turnByBars['etude']?.on).toBe(true);
  });
});

describe('📖 Turn by bars in the dock', () => {
  const run = (): TurnByBarsRun => {
    const made = new TurnByBarsRun();
    made.configure({
      pageBars: { '1': 2 },
      pageCount: 3,
      beatsPerBar: 4,
      currentPage: () => 1,
      turn: vi.fn(),
    });
    return made;
  };

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is one button, off until it is pressed, and says what it does', () => {
    const onChange = vi.fn();
    render(<TurnByBarsControl on={false} onChange={onChange} run={run()} />);

    const button = screen.getByTestId('turn-by-bars');
    expect(button).toHaveTextContent(strings.turnBars.toggle);
    expect(button).toHaveAttribute('title', tips.turnBars.toggle);
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('turn-countdown')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('turns itself off with the same button', () => {
    const onChange = vi.fn();
    render(<TurnByBarsControl on onChange={onChange} run={run()} />);

    expect(screen.getByTestId('turn-by-bars')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('turn-by-bars'));

    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('shows nothing about a count until the metronome is running on a page with bars set', () => {
    render(<TurnByBarsControl on onChange={vi.fn()} run={run()} />);

    expect(screen.queryByTestId('turn-countdown')).not.toBeInTheDocument();
  });

  it('counts down in the dock: Turn in 2 bars, then 1 bar, and says so for a page with no bars', () => {
    const made = run();
    render(<TurnByBarsControl on onChange={vi.fn()} run={made} />);

    act(() => {
      made.observe(tickAt(0, 0), true, true);
    });
    const line = screen.getByTestId('turn-countdown');
    expect(line).toHaveTextContent(strings.turnBars.countdown(2));
    expect(line).toHaveAttribute('role', 'status');

    act(() => {
      made.observe(tickAt(1, 0), true, true);
    });
    expect(screen.getByTestId('turn-countdown')).toHaveTextContent(strings.turnBars.countdown(1));

    act(() => {
      made.observe(tickAt(1, 3), true, true);
    });
    expect(screen.getByTestId('turn-countdown')).toHaveTextContent(strings.turnBars.unset(2));

    act(() => {
      made.observe(null, false, true);
    });
    expect(screen.queryByTestId('turn-countdown')).not.toBeInTheDocument();
  });

  it('reads 1 bar, not 1 bars', () => {
    expect(strings.turnBars.countdown(1)).toBe('📖 Turn in 1 bar');
    expect(strings.turnBars.countdown(2)).toBe('📖 Turn in 2 bars');
  });
});

describe('useTurnByBars, the run fed from the metronome and the score', () => {
  const turn = vi.fn<(direction: 1 | -1) => void>();
  const goTo = vi.fn();
  let page = 1;
  const viewer: RefObject<ScoreViewerHandle | null> = {
    current: { turn, goTo, position: () => ({ page, y: 0 }) },
  };

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    turn.mockReset();
    goTo.mockReset();
    page = 1;
    metronome.running = false;
    metronome.tick = null;
    metronome.settings = { beatsPerBar: 4 };
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setup = (over: { enabled?: boolean; pageBars?: Record<string, number> } = {}) => {
    const run = new TurnByBarsRun();
    const hook = renderHook(
      (props: { enabled: boolean; pageBars: Record<string, number>; pageCount: number }) => {
        useTurnByBars(run, { ...props, viewer });
      },
      {
        initialProps: {
          enabled: over.enabled ?? true,
          pageBars: over.pageBars ?? { '1': 1, '2': 1 },
          pageCount: 3,
        },
      },
    );
    return { run, ...hook };
  };
  it('turns the page forward on the last beat of the page’s last bar', () => {
    const hook = setup();
    hook.rerender({ enabled: true, pageBars: { '1': 1, '2': 1 }, pageCount: 3 });

    metronome.running = true;
    for (const index of [0, 1, 2]) {
      metronome.tick = tickAt(0, index);
      hook.rerender({ enabled: true, pageBars: { '1': 1, '2': 1 }, pageCount: 3 });
    }
    expect(turn).not.toHaveBeenCalled();
    metronome.tick = tickAt(0, 3);
    hook.rerender({ enabled: true, pageBars: { '1': 1, '2': 1 }, pageCount: 3 });

    expect(turn).toHaveBeenCalledTimes(1);
    expect(turn).toHaveBeenCalledWith(1);
    expect(goTo).not.toHaveBeenCalled();
  });

  it('counts from the page on screen when the metronome starts', () => {
    page = 2;
    const hook = setup({ pageBars: { '2': 1 } });

    metronome.running = true;
    metronome.tick = tickAt(0, 3);
    hook.rerender({ enabled: true, pageBars: { '2': 1 }, pageCount: 3 });

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('does nothing while it is off, and nothing while the metronome is stopped', () => {
    const off = setup({ enabled: false });
    metronome.running = true;
    metronome.tick = tickAt(0, 3);
    off.rerender({ enabled: false, pageBars: { '1': 1 }, pageCount: 3 });
    expect(turn).not.toHaveBeenCalled();
    off.unmount();

    metronome.running = false;
    metronome.tick = tickAt(0, 3);
    const stopped = setup();
    stopped.rerender({ enabled: true, pageBars: { '1': 1 }, pageCount: 3 });
    expect(turn).not.toHaveBeenCalled();
  });

  it('uses the metronome’s own beats to a bar', () => {
    metronome.settings = { beatsPerBar: 3 };
    const hook = setup({ pageBars: { '1': 1 } });

    metronome.running = true;
    metronome.tick = tickAt(0, 2);
    hook.rerender({ enabled: true, pageBars: { '1': 1 }, pageCount: 3 });

    expect(turn).toHaveBeenCalledTimes(1);
  });

  it('forgets its count when the page is left', () => {
    const hook = setup();
    metronome.running = true;
    metronome.tick = tickAt(0, 1);
    hook.rerender({ enabled: true, pageBars: { '1': 1, '2': 1 }, pageCount: 3 });
    expect(hook.run.getSnapshot().kind).toBe('bars');

    hook.unmount();

    expect(hook.run.getSnapshot()).toEqual({ kind: 'idle' });
  });
});
