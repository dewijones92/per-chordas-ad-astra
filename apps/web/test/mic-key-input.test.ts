import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyEvent } from '../src/music/key-input.ts';
import {
  MicKeyInput,
  MicNoteTracker,
  pitchAs,
  type MicNoteEvent,
  type MicStatus,
} from '../src/music/mic-key-input.ts';
import type { PitchStreamHandlers } from '../src/tuner/pitch-stream.ts';

type Frame = [hz: number, clarity: number, level: number];

const A2 = 110;
const D3 = 146.83;
const LOUD = 0.3;
const A2_LOUD: Frame = [A2, 0.97, LOUD];
const D3_LOUD: Frame = [D3, 0.97, LOUD];
const MUDDY: Frame = [A2, 0.5, LOUD];
const QUIET: Frame = [A2, 0.97, 0.005];

const repeat = (frame: Frame, times: number): Frame[] =>
  Array.from({ length: times }, () => frame);

const feed = (tracker: MicNoteTracker, frames: readonly Frame[]): MicNoteEvent[] =>
  frames.flatMap(([hz, clarity, level]) => tracker.frame(hz, clarity, level));

const kinds = (events: readonly MicNoteEvent[]): string[] =>
  events.map((e) => `${e.kind} ${String(e.midi)}`);

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MicNoteTracker', () => {
  it('starts a note on the second frame of the same note, not the first', () => {
    const tracker = new MicNoteTracker();
    expect(feed(tracker, [A2_LOUD])).toEqual([]);
    const events = feed(tracker, [A2_LOUD]);
    expect(kinds(events)).toEqual(['on 45']);
    expect(events[0]).toMatchObject({ hz: A2, clarity: 0.97, level: LOUD });
  });

  it('holds a steady note without starting it again', () => {
    const tracker = new MicNoteTracker();
    expect(kinds(feed(tracker, repeat(A2_LOUD, 30)))).toEqual(['on 45']);
  });

  it('ends the note on the third weak frame, whether the pitch is muddy or the sound quiet', () => {
    for (const weak of [MUDDY, QUIET]) {
      const tracker = new MicNoteTracker();
      feed(tracker, repeat(A2_LOUD, 3));
      expect(feed(tracker, repeat(weak, 2))).toEqual([]);
      expect(kinds(feed(tracker, [weak]))).toEqual(['off 45']);
      expect(feed(tracker, repeat(weak, 5))).toEqual([]);
    }
  });

  it('keeps the note when a good frame comes between weak ones', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 3));
    expect(feed(tracker, [MUDDY, MUDDY, A2_LOUD, MUDDY, MUDDY, A2_LOUD])).toEqual([]);
  });

  it('switches to a different note once it has been seen twice, ending the old one first', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 3));
    expect(feed(tracker, [D3_LOUD])).toEqual([]);
    expect(kinds(feed(tracker, [D3_LOUD]))).toEqual(['off 45', 'on 50']);
  });

  it('starts a repeated note only after the sound dipped and rose again', () => {
    const tracker = new MicNoteTracker();
    expect(kinds(feed(tracker, repeat(A2_LOUD, 3)))).toEqual(['on 45']);
    expect(feed(tracker, repeat([A2, 0.97, 0.1], 3))).toEqual([]);
    const again = feed(tracker, [A2_LOUD]);
    expect(kinds(again)).toEqual(['off 45', 'on 45']);
    expect(again[1]).toMatchObject({ level: LOUD });
    expect(feed(tracker, repeat(A2_LOUD, 10))).toEqual([]);
  });

  it('does not start a repeated note on a small wobble in the level', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 3));
    const wobble = [0.27, 0.3, 0.28, 0.3, 0.26, 0.3].map((level): Frame => [A2, 0.97, level]);
    expect(feed(tracker, wobble)).toEqual([]);
  });

  it('does not start a repeated note on a fade with no rise', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 3));
    const fade = [0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06].map((level): Frame => [A2, 0.97, level]);
    expect(feed(tracker, fade)).toEqual([]);
  });

  it('starts the same note again after it has ended', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 2));
    feed(tracker, repeat(QUIET, 3));
    expect(kinds(feed(tracker, repeat(A2_LOUD, 2)))).toEqual(['on 45']);
  });

  it('ignores noise: unclear pitch, a quiet room, and pitches outside a guitar or piano', () => {
    const tracker = new MicNoteTracker();
    const noise: Frame[] = [
      ...repeat(MUDDY, 10),
      ...repeat(QUIET, 10),
      ...repeat([20, 0.97, LOUD], 10),
      ...repeat([2000, 0.97, LOUD], 10),
      ...repeat([0, 0, 0], 10),
      ...repeat([Number.NaN, 0.97, LOUD], 10),
    ];
    expect(feed(tracker, noise)).toEqual([]);
  });

  it('does not take a one-frame blip, or notes that change every frame, for a note', () => {
    const tracker = new MicNoteTracker();
    expect(feed(tracker, [A2_LOUD, MUDDY, A2_LOUD, MUDDY, A2_LOUD])).toEqual([]);
    expect(feed(tracker, [A2_LOUD, D3_LOUD, A2_LOUD, D3_LOUD, A2_LOUD, D3_LOUD])).toEqual([]);
  });

  it('is not shaken by a single octave slip inside a held note', () => {
    const tracker = new MicNoteTracker();
    const slip: Frame = [220, 0.97, LOUD];
    expect(kinds(feed(tracker, [...repeat(A2_LOUD, 3), slip, ...repeat(A2_LOUD, 3)]))).toEqual([
      'on 45',
    ]);
  });

  it('forgets the note it was holding when reset, so the next one starts fresh', () => {
    const tracker = new MicNoteTracker();
    feed(tracker, repeat(A2_LOUD, 3));
    tracker.reset();
    expect(kinds(feed(tracker, repeat(A2_LOUD, 2)))).toEqual(['on 45']);
  });
});

describe('which wanted pitch a heard note counts as', () => {
  it('is the wanted pitch with the same note name, in any octave', () => {
    expect(pitchAs(45, [69])).toBe(69);
    expect(pitchAs(45, [33])).toBe(33);
    expect(pitchAs(45, [45])).toBe(45);
  });

  it('takes the nearest octave when the same name is wanted twice, and the lower on a tie', () => {
    expect(pitchAs(45, [33, 81])).toBe(33);
    expect(pitchAs(70, [58, 94])).toBe(58);
    expect(pitchAs(76, [52, 88])).toBe(88);
    expect(pitchAs(70, [58, 82])).toBe(58);
  });

  it('picks the wanted pitch of a chord that shares the name, whatever else is in it', () => {
    expect(pitchAs(45, [64, 69, 72])).toBe(69);
    expect(pitchAs(40, [64, 69, 72])).toBe(64);
  });

  it('leaves a note that nothing wanted as it was, so it counts as a wrong note', () => {
    expect(pitchAs(45, [60, 64, 67])).toBe(45);
    expect(pitchAs(45, [])).toBe(45);
  });
});

describe('MicKeyInput', () => {
  function rig(wanted: readonly number[] = [69]) {
    const handlers: { current: PitchStreamHandlers | null } = { current: null };
    const closed = { count: 0 };
    const opened = { count: 0 };
    const events: KeyEvent[] = [];
    const statuses: MicStatus[] = [];
    const wantedNow = { value: wanted };
    const input = new MicKeyInput({
      wanted: () => wantedNow.value,
      onStatus: (status) => {
        statuses.push(status);
      },
      open: (_label, given) => {
        opened.count += 1;
        handlers.current = given;
        return () => {
          closed.count += 1;
        };
      },
    });
    const frames = (list: readonly Frame[]) => {
      for (const [hz, clarity, level] of list) handlers.current?.onFrame(hz, clarity, level);
    };
    const listening = () => {
      handlers.current?.onState({ state: 'listening' });
    };
    return { input, events, statuses, closed, opened, frames, listening, handlers, wantedNow };
  }

  const start = (r: ReturnType<typeof rig>) => {
    r.input.start((e) => {
      r.events.push(e);
    });
  };

  it('says it is asking, then listening, and shows each note it hears', () => {
    const r = rig();
    start(r);
    expect(r.statuses).toEqual([{ state: 'asking' }]);
    r.listening();
    r.frames(repeat(A2_LOUD, 2));
    expect(r.statuses.at(-1)).toEqual({ state: 'listening', note: 'A2' });
    r.frames(repeat(QUIET, 3));
    expect(r.statuses.at(-1)).toEqual({ state: 'listening', note: null });
  });

  it('reports a heard A2 as the A that is wanted, in any octave, as a key from the microphone', () => {
    const r = rig([69]);
    start(r);
    r.listening();
    r.frames(repeat(A2_LOUD, 2));
    expect(r.events).toMatchObject([{ kind: 'down', pitch: 69, source: 'mic' }]);
    r.frames(repeat(QUIET, 3));
    expect(r.events).toMatchObject([
      { kind: 'down', pitch: 69, source: 'mic' },
      { kind: 'up', pitch: 69, source: 'mic' },
    ]);
  });

  it('reports the one note of a chord that matches, and a note nobody wanted as itself', () => {
    const r = rig([64, 69, 72]);
    start(r);
    r.listening();
    r.frames(repeat(A2_LOUD, 2));
    expect(r.events.at(-1)).toMatchObject({ kind: 'down', pitch: 69 });
    r.frames(repeat(QUIET, 3));
    r.wantedNow.value = [60, 67];
    r.frames(repeat(A2_LOUD, 2));
    expect(r.events.at(-1)).toMatchObject({ kind: 'down', pitch: 45 });
  });

  it('asks what is wanted when a note starts, not when the microphone opened', () => {
    const r = rig([60]);
    start(r);
    r.listening();
    r.wantedNow.value = [57];
    r.frames(repeat(A2_LOUD, 2));
    expect(r.events).toMatchObject([{ kind: 'down', pitch: 57 }]);
  });

  it('lets a repeated note go and press again, so the second one is a new key', () => {
    const r = rig([69]);
    start(r);
    r.listening();
    r.frames([...repeat(A2_LOUD, 3), ...repeat([A2, 0.97, 0.1], 2), A2_LOUD]);
    expect(r.events.map((e) => e.kind)).toEqual(['down', 'up', 'down']);
  });

  it('says why it cannot listen when the microphone is refused, and can be started again', () => {
    const r = rig();
    start(r);
    r.handlers.current?.onState({ state: 'refused', message: 'Permission denied' });
    expect(r.statuses.at(-1)).toEqual({ state: 'unavailable', error: 'Permission denied' });
    start(r);
    expect(r.statuses.at(-1)).toEqual({ state: 'asking' });
  });

  it('releases the microphone and any held note at once when stopped', () => {
    const r = rig([69]);
    start(r);
    r.listening();
    r.frames(repeat(A2_LOUD, 2));
    r.input.stop('turned off');
    expect(r.closed.count).toBe(1);
    expect(r.events.map((e) => e.kind)).toEqual(['down', 'up']);
    expect(r.statuses.at(-1)).toEqual({ state: 'off' });
    r.frames(repeat(A2_LOUD, 5));
    expect(r.events).toHaveLength(2);
  });

  it('releases the microphone when stopped before it has opened, and ignores a late refusal', () => {
    const r = rig();
    start(r);
    r.input.stop('mode changed or page left');
    expect(r.closed.count).toBe(1);
    r.handlers.current?.onState({ state: 'refused', message: 'late' });
    expect(r.statuses.at(-1)).toEqual({ state: 'off' });
  });

  it('opens the microphone only once however many times it is started', () => {
    const r = rig();
    start(r);
    start(r);
    expect(r.opened.count).toBe(1);
    expect(r.statuses.filter((s) => s.state === 'asking')).toHaveLength(1);
  });

  it('logs when a note starts and when the microphone is released', () => {
    const r = rig([69]);
    start(r);
    r.listening();
    r.frames(repeat(A2_LOUD, 2));
    r.input.stop('turned off');
    const lines = vi.mocked(console.info).mock.calls.map((call) => String(call[0]));
    expect(lines).toContain('dewidebug mic note');
    expect(lines).toContain('dewidebug mic released');
    expect(lines.filter((line) => line === 'dewidebug mic note')).toHaveLength(1);
  });
});
