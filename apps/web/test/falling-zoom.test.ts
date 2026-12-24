import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK_AHEAD, MAX_LOOK_AHEAD, MIN_LOOK_AHEAD, stepLookAhead } from '@pcaa/shared';
import { wheelLookAhead } from '../src/score/zoom.ts';
import {
  BAR_EDGE,
  barEdgeAt,
  drawFalling,
  CHORD_PX,
  FINGER_COLOUR,
  FINGER_PX,
  GHOST_COLOUR,
  SUGGESTED_COLOUR,
  geometry,
  LABEL_PX,
  noteAt,
  type FallingView,
} from '../src/music/falling.ts';
import type { PerfNote, Performance } from '../src/music/performance.ts';
import type { TakeNote } from '../src/music/take.ts';

interface Text {
  text: string;
  x: number;
  y: number;
  font: string;
  fill?: string;
}

function recordingContext(): { ctx: CanvasRenderingContext2D; texts: Text[] } {
  const texts: Text[] = [];
  const state: Record<string, unknown> = { font: '' };
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop === 'fillText')
        return (text: string, x: number, y: number) => {
          texts.push({
            text,
            x,
            y,
            font: String(target['font']),
            fill: String(target['fillStyle']),
          });
        };
      if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
      if (prop in target) return target[prop];
      return () => undefined;
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

const note = (pitch: number, start: number, end: number): PerfNote => ({
  pitch,
  start,
  end,
  staff: 0,
  velocity: 80,
  bar: 0,
  grace: false,
});

function perfOf(notes: PerfNote[]): Performance {
  return {
    title: 't',
    notes,
    bars: [],
    clicks: [],
    staves: [],
    duration: 30,
    lowest: 48,
    highest: 84,
    keyFifths: 0,
    keyMinor: false,
    baseBpm: null,
    warnings: [],
  };
}

function view(perf: Performance, lookAhead: number): FallingView {
  return {
    perf,
    position: 0,
    transpose: 0,
    range: { low: 48, high: 84 },
    hidden: new Set(),
    muted: new Set(),
    colours: [{ fill: '#6d3df2', edge: '#4b22c9', glow: '#ece5ff' }],
    laneOf: () => 0,
    tails: false,
    loop: null,
    names: { flats: false },
    lookAhead,
    width: 1000,
    height: 600,
  };
}

const fontPx = (font: string) => Number(/(\d+)px/.exec(font)?.[1] ?? 0);

describe('look ahead', () => {
  it('shows more seconds in the same height when zoomed out', () => {
    const base = { width: 800, height: 600, range: { low: 48, high: 83 } };
    expect(geometry({ ...base, lookAhead: DEFAULT_LOOK_AHEAD }).pxPerSecond).toBe(160);
    expect(geometry({ ...base, lookAhead: 12 }).pxPerSecond).toBe(40);
  });

  it('steps along a ladder and stops at the ends', () => {
    expect(stepLookAhead(3, 1)).toBe(4);
    expect(stepLookAhead(3, -1)).toBe(2);
    expect(stepLookAhead(MAX_LOOK_AHEAD, 1)).toBe(MAX_LOOK_AHEAD);
    expect(stepLookAhead(MIN_LOOK_AHEAD, -1)).toBe(MIN_LOOK_AHEAD);
    expect(stepLookAhead(3.4, 1)).toBe(4);
    expect(stepLookAhead(3.4, -1)).toBe(3);
  });

  it('zooms out on a wheel down and in on a wheel up, within the limits', () => {
    expect(wheelLookAhead(3, 100, 0)).toBeGreaterThan(3);
    expect(wheelLookAhead(3, -100, 0)).toBeLessThan(3);
    expect(wheelLookAhead(MAX_LOOK_AHEAD, 100, 0)).toBe(MAX_LOOK_AHEAD);
    expect(wheelLookAhead(MIN_LOOK_AHEAD, -100, 0)).toBe(MIN_LOOK_AHEAD);
  });
});

describe('labels when zoomed out', () => {
  const run = Array.from({ length: 40 }, (_, i) => note(60, i * 0.25, i * 0.25 + 0.2));
  const chord = [note(64, 0, 0.2), note(67, 0, 0.2)];

  it('keeps note names a readable size however thin the notes get', () => {
    const { ctx, texts } = recordingContext();
    drawFalling(ctx, view(perfOf([...run, ...chord]), MAX_LOOK_AHEAD));
    const names = texts.filter((t) => /^[A-G][♯♭]?$/.test(t.text));
    expect(names.length).toBeGreaterThan(3);
    for (const t of names) expect(fontPx(t.font)).toBeGreaterThanOrEqual(LABEL_PX);
    expect(names.map((t) => t.text)).toEqual(expect.arrayContaining(['C', 'E', 'G']));
  });

  it('never stacks two labels on top of each other in one key', () => {
    const { ctx, texts } = recordingContext();
    drawFalling(ctx, view(perfOf(run), MAX_LOOK_AHEAD));
    const ys = texts
      .filter((t) => t.text === 'C')
      .map((t) => t.y)
      .sort((a, b) => b - a);
    for (let i = 1; i < ys.length; i++)
      expect((ys[i - 1] ?? 0) - (ys[i] ?? 0)).toBeGreaterThanOrEqual(LABEL_PX);
  });

  it('labels every note when there is room', () => {
    const { ctx, texts } = recordingContext();
    drawFalling(ctx, view(perfOf(run.slice(0, 8)), MIN_LOOK_AHEAD * 2));
    expect(texts.filter((t) => t.text === 'C')).toHaveLength(8);
  });
});

describe('finger numbers on the falling notes', () => {
  const withFinger = (
    pitch: number,
    start: number,
    text: string,
    kind: 'piano' | 'guitarRight',
  ) => ({
    ...note(pitch, start, start + 0.4),
    source: {
      staff: 0,
      measure: 0,
      pitch,
      tick: 0,
      ticks: 480,
      tieForward: false,
      grace: false,
      finger: { text, kind },
    },
  });

  it('draws piano fingering as a red number, the same size zoomed in or out, and leaves guitar fingering off', () => {
    for (const lookAhead of [MIN_LOOK_AHEAD * 2, MAX_LOOK_AHEAD]) {
      const { ctx, texts } = recordingContext();
      const drawn = drawFalling(
        ctx,
        view(
          perfOf([withFinger(60, 0, '3', 'piano'), withFinger(64, 0.5, 'p', 'guitarRight')]),
          lookAhead,
        ),
      );
      expect(drawn.fingers).toBe(1);
      const finger = texts.find((t) => t.text === '3');
      expect(finger).toBeDefined();
      expect(fontPx(finger?.font ?? '')).toBe(FINGER_PX);
      expect(texts.some((t) => t.text === 'p')).toBe(false);
      expect(texts.filter((t) => t.text === 'C')).toHaveLength(1);
    }
  });
});

describe('picking a falling note and fingering it', () => {
  const fingered = {
    ...note(60, 0, 0.5),
    source: {
      staff: 0,
      measure: 0,
      pitch: 60,
      tick: 0,
      ticks: 480,
      tieForward: false,
      grace: false,
      finger: { text: '3', kind: 'piano' as const },
    },
  };
  const plain = {
    ...note(67, 1, 1.5),
    source: {
      staff: 0,
      measure: 0,
      pitch: 67,
      tick: 960,
      ticks: 480,
      tieForward: false,
      grace: false,
    },
  };

  it('finds the note under the pointer, and nothing in empty space', () => {
    const v = view(perfOf([fingered, plain]), DEFAULT_LOOK_AHEAD);
    const g = geometry(v);
    const key = g.layout.keys.find((k) => k.pitch === 60);
    if (!key) throw new Error('no C4');
    const y = g.notesHeight - 0.25 * g.pxPerSecond;
    expect(noteAt(v, key.x + key.width / 2, y)?.pitch).toBe(60);
    expect(noteAt(v, key.x + key.width / 2, 5)).toBeNull();
  });

  it('draws your finger in place of the file’s, and outlines the chosen note', () => {
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, {
      ...view(perfOf([fingered, plain]), DEFAULT_LOOK_AHEAD),
      userFingers: new Map([
        ['s0m0t0p60', '1'],
        ['s0m0t960p67', '5'],
      ]),
      selected: 's0m0t960p67',
    });
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['1', '5']));
    expect(texts.some((t) => t.text === '3')).toBe(false);
    expect(drawn.fingers).toBe(2);
    expect(drawn.selected).toBe(1);
  });
});

describe('fingers when note names are on', () => {
  const repeated = Array.from({ length: 8 }, (_, i) => ({
    ...note(64, i * 0.17, i * 0.17 + 0.15),
    source: {
      staff: 0,
      measure: 0,
      pitch: 64,
      tick: i * 480,
      ticks: 480,
      tieForward: false,
      grace: false,
    },
  }));
  const userFingers = new Map(
    repeated.map((_, i) => [`s0m0t${String(i * 480)}p64`, String(1 + (i % 5))]),
  );

  it('shows every finger it showed with names off, names giving way first', () => {
    const shown = (names: FallingView['names']) => {
      const { ctx } = recordingContext();
      return drawFalling(ctx, {
        ...view(perfOf(repeated), DEFAULT_LOOK_AHEAD),
        names,
        userFingers,
      }).fingers;
    };
    const without = shown(null);
    expect(without).toBeGreaterThan(0);
    expect(shown({ flats: false })).toBe(without);
  });

  it('always shows the finger of the note you picked, however crowded', () => {
    for (let i = 0; i < repeated.length; i++) {
      const { ctx, texts } = recordingContext();
      const key = `s0m0t${String(i * 480)}p64`;
      drawFalling(ctx, {
        ...view(perfOf(repeated), MAX_LOOK_AHEAD),
        userFingers: new Map([[key, '4']]),
        selected: key,
      });
      expect(texts.filter((t) => t.text === '4')).toHaveLength(1);
    }
  });
});

describe('suggested fingering on the falling notes', () => {
  it('draws a suggestion in grey, and a red finger wins on the same note', () => {
    const a = {
      ...note(60, 0, 0.5),
      source: {
        staff: 0,
        measure: 0,
        pitch: 60,
        tick: 0,
        ticks: 480,
        tieForward: false,
        grace: false,
      },
    };
    const b = {
      ...note(64, 1, 1.5),
      source: {
        staff: 0,
        measure: 0,
        pitch: 64,
        tick: 960,
        ticks: 480,
        tieForward: false,
        grace: false,
      },
    };
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, {
      ...view(perfOf([a, b]), DEFAULT_LOOK_AHEAD),
      userFingers: new Map([['s0m0t960p64', '4']]),
      suggested: new Map([
        [a, 1],
        [b, 3],
      ]),
    });
    const one = texts.find((t) => t.text === '1');
    const four = texts.find((t) => t.text === '4');
    expect(one?.fill).toBe(SUGGESTED_COLOUR);
    expect(four?.fill).toBe(FINGER_COLOUR);
    expect(texts.some((t) => t.text === '3')).toBe(false);
    expect(drawn.suggested).toBe(1);
    expect(drawn.fingers).toBe(1);
  });
});

describe('chord names on the falling notes', () => {
  const chords = [
    { start: 1, name: 'G' },
    { start: 1.05, name: 'Am' },
    { start: 2, name: 'C' },
  ];

  it('draws each chord name at a fixed size at the time it starts, none on top of another', () => {
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, { ...view(perfOf([]), DEFAULT_LOOK_AHEAD), chords });
    expect(drawn.chords).toEqual(['G', 'C']);
    const g = texts.find((t) => t.text === 'G');
    const c = texts.find((t) => t.text === 'C');
    expect(fontPx(g?.font ?? '')).toBe(CHORD_PX);
    expect((g?.y ?? 0) - (c?.y ?? 0)).toBeGreaterThan(CHORD_PX);
    expect(texts.some((t) => t.text === 'Am')).toBe(false);
  });

  it('keeps the same size however far you zoom out', () => {
    const { ctx, texts } = recordingContext();
    drawFalling(ctx, { ...view(perfOf([]), MAX_LOOK_AHEAD), chords: [{ start: 4, name: 'F/A' }] });
    expect(fontPx(texts.find((t) => t.text === 'F/A')?.font ?? '')).toBe(CHORD_PX);
  });

  it('lets a chord go once it has reached the keys, and draws none when there are none', () => {
    const later = recordingContext();
    const drawn = drawFalling(later.ctx, {
      ...view(perfOf([]), DEFAULT_LOOK_AHEAD),
      position: 1.5,
      chords,
    });
    expect(drawn.chords).toEqual(['C']);
    const none = recordingContext();
    expect(drawFalling(none.ctx, view(perfOf([]), DEFAULT_LOOK_AHEAD)).chords).toEqual([]);
  });
});

describe('the bar edge of the falling notes', () => {
  const bars = [0, 1, 2, 3].map((i) => ({
    measure: i,
    number: i + 1,
    start: i * 2,
    end: i * 2 + 2,
    beats: 3,
  }));
  const withBars = { ...perfOf([note(60, 0, 1)]), bars };

  it('keeps a strip on the left for the bar numbers, the keys starting after it', () => {
    const g = geometry(view(withBars, 8));
    expect(Math.min(...g.layout.keys.map((k) => k.x + (k.black ? k.width / 2 : 0)))).toBe(BAR_EDGE);
    const last = g.layout.keys.at(-1);
    expect((last?.x ?? 0) + (last?.width ?? 0)).toBeCloseTo(1000);
  });

  it('finds the bar at a height on the edge, and nothing on the notes or the keyboard', () => {
    const v = view(withBars, 8);
    const g = geometry(v);
    const yOf = (t: number) => g.notesHeight - t * g.pxPerSecond;
    expect(barEdgeAt(v, 5, yOf(0.5))).toBe(0);
    expect(barEdgeAt(v, 5, yOf(4.5))).toBe(2);
    expect(barEdgeAt(v, BAR_EDGE + 1, yOf(4.5))).toBeNull();
    expect(barEdgeAt(v, 5, g.notesHeight + 5)).toBeNull();
  });

  it('reports where each bar on screen sits, for the drag to aim at', () => {
    const { ctx } = recordingContext();
    const drawn = drawFalling(ctx, view(withBars, 8));
    expect(drawn.bars.map((b) => b.index)).toEqual([0, 1, 2, 3]);
    const ys = drawn.bars.map((b) => b.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i] ?? 0).toBeLessThan(ys[i - 1] ?? 0);
  });
});

describe('a dotted line joins notes that start together in different hands', () => {
  const twoHands = (notes: PerfNote[], hidden: number[] = []) => ({
    ...view(perfOf(notes), 4),
    laneOf: (n: PerfNote) => (n.pitch < 60 ? 1 : 0),
    hidden: new Set(hidden),
    colours: [
      { fill: '#6d3df2', edge: '#4b22c9', glow: '#ece5ff' },
      { fill: '#15b8a6', edge: '#0f8a7c', glow: '#e0f7f4' },
    ],
  });

  it('joins a left-hand and a right-hand note struck at the same moment, once per moment', () => {
    const { ctx } = recordingContext();
    const drawn = drawFalling(
      ctx,
      twoHands([
        note(48, 1, 1.5),
        note(52, 1, 1.5),
        note(76, 1, 1.5),
        note(72, 2, 2.5),
        note(50, 2.005, 2.5),
      ]),
    );
    expect(drawn.joins).toBe(2);
  });

  it('draws no line when one hand comes just after the other, for a chord in one hand, or with a hand hidden', () => {
    const late = drawFalling(
      recordingContext().ctx,
      twoHands([note(48, 1, 1.5), note(76, 1.1, 1.5)]),
    );
    expect(late.joins).toBe(0);
    const chord = drawFalling(
      recordingContext().ctx,
      twoHands([note(64, 1, 1.5), note(76, 1, 1.5)]),
    );
    expect(chord.joins).toBe(0);
    const hidden = drawFalling(
      recordingContext().ctx,
      twoHands([note(48, 1, 1.5), note(76, 1, 1.5)], [1]),
    );
    expect(hidden.joins).toBe(0);
  });
});

describe('rhythm visuals on the falling notes', () => {
  it('draws hit and missed note counts, hit-pop pills, and wrong-key flashes', () => {
    const perfectNote = note(60, 0.5, 1);
    const missedNote = note(64, 0.2, 0.7);
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, {
      ...view(perfOf([perfectNote, missedNote]), DEFAULT_LOOK_AHEAD),
      rhythmActive: true,
      sustained: true,
      noteHits: new Map([
        [perfectNote, 'perfect'],
        [missedNote, 'missed'],
      ]),
      hitPops: [
        { pitch: 60, grade: 'perfect', atMs: 900 },
        { pitch: 62, grade: 'wrong', atMs: 950 },
      ],
      popLabels: {
        perfect: 'Perfect',
        early: 'Early',
        late: 'Late',
        missed: 'Miss',
        wrong: 'Wrong',
      },
      popNowMs: 1000,
    });
    expect(drawn.hits).toBe(1);
    expect(drawn.missed).toBe(1);
    expect(drawn.pops).toBe(2);
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['Perfect', 'Wrong']));
  });
});

describe('playing from memory on the falling notes', () => {
  const early = note(60, 0.2, 0.6);
  const upcoming = note(64, 1, 1.4);
  const other = note(67, 1.2, 1.6);
  const perf = perfOf([early, upcoming, other]);
  const concealed = (n: PerfNote) => n.pitch !== 67 && n.start >= 1;
  const guesses = new Map([
    [early, 1],
    [upcoming, 2],
    [other, 3],
  ]);
  const memoryView = (): FallingView => ({
    ...view(perf, DEFAULT_LOOK_AHEAD),
    suggested: guesses,
    concealed,
    concealFrom: 1,
  });

  it('does not draw a concealed note, its name or its finger, and counts it', () => {
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, memoryView());
    expect(drawn.concealed).toBe(1);
    expect(drawn.blocks.map((b) => b.pitch)).toEqual([60, 67]);
    expect(drawn.suggested).toBe(2);
    const drawnText = texts.map((t) => t.text);
    expect(drawnText).toEqual(expect.arrayContaining(['C', 'G', '1', '3']));
    expect(drawnText).not.toContain('E');
    expect(drawnText).not.toContain('2');
  });

  it('draws every note when nothing is concealed', () => {
    const { ctx, texts } = recordingContext();
    const drawn = drawFalling(ctx, { ...view(perf, DEFAULT_LOOK_AHEAD), suggested: guesses });
    expect(drawn.concealed).toBe(0);
    expect(drawn.blocks.map((b) => b.pitch)).toEqual([60, 64, 67]);
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['E', '2']));
  });

  it('does not light the key of a concealed note that is sounding at the position', () => {
    const sounding = note(64, 0, 1);
    const at = { ...view(perfOf([sounding]), DEFAULT_LOOK_AHEAD), position: 0.3 };
    const open = drawFalling(recordingContext().ctx, at);
    expect(open.pressed.has(64)).toBe(true);
    expect(open.lit).toEqual([sounding]);
    const hidden = drawFalling(recordingContext().ctx, { ...at, concealed: () => true });
    expect(hidden.pressed.has(64)).toBe(false);
    expect(hidden.lit).toEqual([]);
  });

  it('hides chord names from the concealed moment on', () => {
    const chords = [
      { start: 0.5, name: 'Am' },
      { start: 1.5, name: 'G7' },
    ];
    const open = drawFalling(recordingContext().ctx, {
      ...view(perf, DEFAULT_LOOK_AHEAD),
      chords,
    });
    expect(open.chords).toEqual(['Am', 'G7']);
    const covered = drawFalling(recordingContext().ctx, { ...memoryView(), chords });
    expect(covered.chords).toEqual(['Am']);
  });

  it('does not pick a concealed note under the pointer', () => {
    const open = view(perf, DEFAULT_LOOK_AHEAD);
    const g = geometry(open);
    const key = g.layout.keys.find((k) => k.pitch === 64);
    if (!key) throw new Error('no E4');
    const x = key.x + key.width / 2;
    const y = g.notesHeight - 1.2 * g.pxPerSecond;
    expect(noteAt(open, x, y)?.pitch).toBe(64);
    expect(noteAt({ ...open, concealed }, x, y)).toBeNull();
  });
});

interface Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  stroke?: string;
}

function shapesContext(): { ctx: CanvasRenderingContext2D; shapes: Shape[] } {
  const shapes: Shape[] = [];
  const state: Record<string, unknown> = { font: '' };
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop === 'roundRect')
        return (x: number, y: number, w: number, h: number) => {
          shapes.push({ x, y, w, h });
        };
      if (prop === 'stroke')
        return () => {
          const last = shapes.at(-1);
          if (last) last.stroke = String(target['strokeStyle']);
        };
      if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
      if (prop in target) return target[prop];
      return () => undefined;
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, shapes };
}

const ghost = (pitch: number, start: number, end: number): TakeNote => ({
  pitch,
  velocity: 80,
  start,
  end,
});

describe('the ghosts of a recorded take', () => {
  const base = () => view(perfOf([]), 3);

  it('draws none, and counts none, when there is no take', () => {
    expect(drawFalling(recordingContext().ctx, base()).ghosts).toBe(0);
  });

  it('counts the ghosts in the window, a pitch off the keys shown sitting on the edge key as a written note does', () => {
    const ghosts = [
      ghost(62, 1, 1.5),
      ghost(71, 2, 2.5),
      ghost(20, 1, 1.5),
      ghost(60, 50, 51),
      ghost(60, -5, -4),
    ];
    expect(drawFalling(recordingContext().ctx, { ...base(), ghosts }).ghosts).toBe(3);
  });

  it('draws a ghost over the key of the pitch that was played, not the score transpose', () => {
    const { ctx, shapes } = shapesContext();
    const v = { ...base(), transpose: 2, ghosts: [ghost(62, 1, 1.5)] };
    drawFalling(ctx, v);
    const g = geometry(v);
    const key = g.layout.keys.find((k) => k.pitch === 62);
    if (!key) throw new Error('no D4');
    const inNotes = shapes.filter((s) => s.y < g.notesHeight);
    expect(inNotes).toHaveLength(1);
    expect(inNotes[0]?.x).toBeCloseTo(key.x + 1, 3);
    expect(inNotes[0]?.stroke).toBe(GHOST_COLOUR);
  });

  it('draws ghosts even for a lane that is hidden', () => {
    const v = { ...base(), hidden: new Set([0]), ghosts: [ghost(62, 1, 1.5)] };
    expect(drawFalling(recordingContext().ctx, v).ghosts).toBe(1);
  });
});
