import {
  GUITAR_NECK_STUDY,
  makeMscx,
  makeMusicXml,
  PIANO_WALTZ,
  type FixtureScore,
} from '@pcaa/fixtures';
import { describe, expect, it, vi } from 'vitest';
import { FINGER_COLOUR, soundingAt, SUGGESTED_COLOUR } from '../src/music/falling.ts';
import { FrameFeed } from '../src/music/frame-feed.ts';
import {
  neckAt,
  neckCounts,
  neckTuning,
  planNeck,
  reachable,
  shownFrets,
  type NeckOptions,
  type NeckPlan,
} from '../src/music/fretboard.ts';
import { drawNeck, neckGeometry, type NeckView } from '../src/music/fretboard-draw.ts';
import { parseScoreText } from '../src/music/load.ts';
import type { Fretted } from '../src/music/model.ts';
import { buildPerformance, type PerfNote } from '../src/music/performance.ts';
import { STANDARD_TUNING, TUNINGS } from '../src/tuner/notes.ts';

const STANDARD: NeckOptions = { open: STANDARD_TUNING.strings, shift: 0, topFret: 24 };

const note = (pitch: number, start: number, end: number, fretted?: Fretted): PerfNote => ({
  pitch,
  start,
  end,
  staff: 0,
  velocity: 80,
  bar: 0,
  grace: false,
  source: {
    staff: 0,
    measure: 0,
    pitch,
    tick: start * 480,
    ticks: (end - start) * 480,
    tieForward: false,
    grace: false,
    ...(fretted ? { fretted } : {}),
  },
});

const chord = (pitches: readonly number[], start = 0) =>
  pitches.map((pitch) => note(pitch, start, start + 1));

const places = (plan: NeckPlan, notes: readonly PerfNote[]) =>
  notes.map((n) => {
    const spot = plan.spots.get(n);
    return spot ? `${String(6 - spot.string)}:${String(spot.fret)}` : (plan.off.get(n) ?? 'lost');
  });

const planOf = (notes: readonly PerfNote[], options: Partial<NeckOptions> = {}) =>
  planNeck(notes, { ...STANDARD, ...options });

const shape = (pitches: readonly number[]) => {
  const notes = chord(pitches);
  return places(planOf(notes), notes);
};

describe('where a note is on the neck when the file does not say', () => {
  it('plays the open strings open', () => {
    const notes = STANDARD.open.map((pitch, i) => note(pitch, i, i + 1));
    expect(places(planOf(notes), notes)).toEqual(['6:0', '5:0', '4:0', '3:0', '2:0', '1:0']);
  });

  it('finds the usual shapes of open and barre chords, one note per string', () => {
    expect(shape([48, 52, 55, 60, 64])).toEqual(['5:3', '4:2', '3:0', '2:1', '1:0']);
    expect(shape([40, 47, 52, 56, 59, 64])).toEqual(['6:0', '5:2', '4:2', '3:1', '2:0', '1:0']);
    expect(shape([41, 48, 53, 57, 60, 65])).toEqual(['6:1', '5:3', '4:3', '3:2', '2:1', '1:1']);
  });

  it('knows what one hand can hold: five frets, four fingers, and a barre with no open string under it', () => {
    const stops = (...at: [number, number][]) => at.map(([string, fret]) => ({ string, fret }));
    expect(reachable(stops([0, 0], [5, 12]))).toBe(true);
    expect(reachable(stops([0, 3], [5, 7]))).toBe(true);
    expect(reachable(stops([0, 3], [5, 8]))).toBe(false);
    expect(reachable(stops([0, 1], [1, 3], [2, 3], [3, 2], [4, 1], [5, 1]))).toBe(true);
    expect(reachable(stops([0, 1], [1, 3], [2, 3], [3, 2], [4, 3]))).toBe(false);
    expect(reachable(stops([0, 1], [1, 3], [2, 0], [3, 2], [4, 3], [5, 1]))).toBe(false);
    expect(reachable(stops([0, 3], [1, 2], [2, 0], [3, 0], [4, 0], [5, 3]))).toBe(true);
  });

  it('stays near the hand instead of jumping back to the nut', () => {
    const notes = [note(64, 0, 1, { string: 3, fret: 9 }), note(67, 1, 2)];
    expect(places(planOf(notes), notes)).toEqual(['3:9', '2:8']);
    const alone = [note(67, 1, 2)];
    expect(places(planOf(alone), alone)).toEqual(['1:3']);
  });

  it('keeps the string of a ringing bass free while the tune moves over it', () => {
    const bass = note(40, 0, 3);
    const tune = [note(64, 0, 1), note(65, 1, 2), note(67, 2, 3)];
    const plan = planOf([bass, ...tune]);
    expect(places(plan, [bass, ...tune])).toEqual(['6:0', '1:0', '1:1', '1:3']);
    expect(neckCounts(plan).cut).toBe(0);
    expect(neckAt(plan, [bass, ...tune.slice(2)], 2.5).lit.map((s) => s.string)).toEqual([0, 5]);
  });

  it('puts two parts that play the same note on one place', () => {
    const notes = [note(60, 0, 1), note(60, 0, 1, { string: 3, fret: 5 })];
    const plan = planOf(notes);
    expect(places(plan, notes)).toEqual(['3:5', '3:5']);
    expect(neckAt(plan, notes, 0.5).lit).toHaveLength(1);
  });
});

describe('notes a guitar cannot play', () => {
  it('plays up to fret 24 and names what is higher or lower than the neck', () => {
    const notes = [39, 84, 88, 89].map((pitch, i) => note(pitch, i, i + 1));
    const plan = planOf(notes);
    expect(places(plan, notes)).toEqual(['low', '1:20', '1:24', 'high']);
    expect(shownFrets(plan, 0)).toBe(24);
    expect(neckAt(plan, notes.slice(0, 1), 0.5)).toEqual({
      lit: [],
      off: [{ note: notes[0], why: 'low' }],
    });
  });

  it('leaves out an inner note when there are more notes than strings, and says which', () => {
    expect(shape([40, 45, 50, 55, 59, 64, 67])).toEqual([
      '6:0',
      '5:0',
      '4:0',
      '3:0',
      '2:0',
      'crowded',
      '1:3',
    ]);
  });

  it('never loses a note of a ten-note chord', () => {
    const notes = chord([40, 43, 47, 50, 52, 55, 59, 62, 64, 67]);
    const plan = planOf(notes);
    expect(places(plan, notes)).not.toContain('lost');
    expect(plan.spots.size).toBeGreaterThanOrEqual(5);
    expect(plan.spots.size + plan.off.size).toBe(10);
    expect(plan.spots.has(notes[0]!)).toBe(true);
    expect(plan.spots.has(notes[9]!)).toBe(true);
  });

  it('plays one of two low notes that need the same string and names the other', () => {
    const notes = chord([40, 41]);
    expect(places(planOf(notes), notes).sort()).toEqual(['6:0', 'crowded']);
  });

  it('stops a ringing note whose only string is needed again, and says so', () => {
    const notes = [note(88, 0, 2), note(86, 1, 2)];
    const plan = planOf(notes);
    expect(places(plan, notes)).toEqual(['1:24', '1:22']);
    expect(neckAt(plan, [notes[0]!], 0.5).lit.map((s) => s.fret)).toEqual([24]);
    const later = neckAt(plan, notes, 1.5);
    expect(later.lit.map((s) => s.fret)).toEqual([22]);
    expect(later.off).toEqual([{ note: notes[0], why: 'cut' }]);
    expect(neckCounts(plan)).toEqual({ given: 0, guessed: 2, cut: 1, off: 0 });
  });

  it('keeps a long note on its place when the same place is struck again', () => {
    const long = note(40, 0, 4);
    const short = note(40, 1, 2);
    const plan = planOf([long, short]);
    expect(places(plan, [long, short])).toEqual(['6:0', '6:0']);
    expect(neckAt(plan, [long, short], 1.5)).toEqual({
      lit: [{ string: 0, fret: 0, given: false, note: short }],
      off: [],
    });
    expect(neckAt(plan, [long], 3)).toEqual({
      lit: [{ string: 0, fret: 0, given: false, note: long }],
      off: [],
    });
    expect(neckCounts(plan)).toEqual({ given: 0, guessed: 2, cut: 0, off: 0 });
  });

  it('names a long note cut short after its place was struck again', () => {
    const long = note(40, 0, 4);
    const again = [note(40, 1, 2), note(40, 2, 3)];
    const next = note(41, 3, 4);
    const plan = planOf([long, ...again, next]);
    expect(places(plan, [long, ...again, next])).toEqual(['6:0', '6:0', '6:0', '6:1']);
    expect(neckAt(plan, [long], 2.99).lit.map((s) => s.fret)).toEqual([0]);
    const after = neckAt(plan, [long, next], 3.5);
    expect(after.lit.map((s) => s.fret)).toEqual([1]);
    expect(after.off).toEqual([{ note: long, why: 'cut' }]);
    expect(neckCounts(plan)).toEqual({ given: 0, guessed: 4, cut: 1, off: 0 });
  });

  it('does not call a hair of overlap cut short', () => {
    const notes = [note(88, 0, 1.04), note(86, 1, 2)];
    const plan = planOf(notes);
    expect(neckAt(plan, notes, 1.02)).toEqual({
      lit: [{ string: 5, fret: 22, given: false, note: notes[1] }],
      off: [],
    });
    expect(neckCounts(plan).cut).toBe(0);
  });
});

describe('positions written in the file', () => {
  const VERSIONS: [string, (score: FixtureScore) => string][] = [
    ['MuseScore 2.06', (score) => makeMscx(score, '2.06')],
    ['MuseScore 3.02', (score) => makeMscx(score, '3.02')],
    ['MuseScore 4.50', (score) => makeMscx(score, '4.50')],
    ['MusicXML', makeMusicXml],
  ];
  const dropD = TUNINGS.find((t) => t.id === 'drop-d')!;

  it.each(VERSIONS)('are read from %s, with the tuning the file names', (_name, write) => {
    const plain = parseScoreText(write(GUITAR_NECK_STUDY));
    expect(plain.notes.slice(0, 6).map((n) => [n.pitch, n.fretted])).toEqual([
      [48, { string: 5, fret: 3 }],
      [52, { string: 4, fret: 2 }],
      [55, { string: 3, fret: 0 }],
      [60, { string: 2, fret: 1 }],
      [64, { string: 1, fret: 0 }],
      [40, undefined],
    ]);
    const perf = buildPerformance(plain);
    expect(neckTuning(plain, perf.notes)).toEqual(STANDARD_TUNING.strings);

    const tuned = parseScoreText(
      write({
        ...GUITAR_NECK_STUDY,
        parts: GUITAR_NECK_STUDY.parts.map((p) => ({ ...p, strings: [...dropD.strings] })),
      }),
    );
    expect(neckTuning(tuned, buildPerformance(tuned).notes)).toEqual(dropD.strings);
  });

  it('win over the guess, and are kept apart from it', () => {
    const notes = [note(64, 0, 1, { string: 2, fret: 5 }), note(40, 0, 1)];
    const plan = planOf(notes);
    expect(places(plan, notes)).toEqual(['2:5', '6:0']);
    expect(neckAt(plan, notes, 0).lit.map((s) => s.given)).toEqual([false, true]);
    expect(neckCounts(plan)).toEqual({ given: 1, guessed: 1, cut: 0, off: 0 });
  });

  it('keep their ring while a note of the app’s choice is struck on the same place', () => {
    const long = note(40, 0, 4, { string: 6, fret: 0 });
    const short = note(40, 1, 2);
    const plan = planOf([long, short]);
    const { lit } = neckAt(plan, [long, short], 1.5);
    expect(lit).toEqual([{ string: 0, fret: 0, given: true, note: short }]);
    expect(neckAt(plan, [long], 3).lit.map((s) => s.given)).toEqual([true]);
    expect(neckCounts(plan)).toEqual({ given: 1, guessed: 1, cut: 0, off: 0 });
  });

  it('are not used when they would sound another note', () => {
    const notes = [note(64, 0, 1, { string: 1, fret: 3 }), note(62, 1, 2, { string: 9, fret: 0 })];
    const plan = planOf(notes);
    expect(places(plan, notes)).toEqual(['1:0', '2:3']);
    expect(neckCounts(plan).given).toBe(0);
  });

  it('belong to the tuning of the first part on show that names one', () => {
    const score = parseScoreText(
      makeMscx(
        {
          ...GUITAR_NECK_STUDY,
          parts: [
            { name: 'Bass Guitar', staves: 1, strings: [28, 33, 38, 43] },
            { name: 'Guitar', staves: 1 },
          ],
          measures: [
            {
              staves: [[{ pitches: [28], dur: 'whole' }], [{ pitches: [64], dur: 'whole' }]],
            },
          ],
        },
        '4.50',
      ),
    );
    const { notes } = buildPerformance(score);
    expect(neckTuning(score, notes)).toEqual([28, 33, 38, 43]);
    const guitarOnly = notes.filter((n) => n.staff === 1);
    expect(neckTuning(score, guitarOnly)).toEqual(STANDARD_TUNING.strings);
  });
});

describe('the pitch on the neck', () => {
  it('is the one that sounds: guitar music written an octave up lands an octave down', () => {
    const written: FixtureScore = {
      ...GUITAR_NECK_STUDY,
      measures: [{ staves: [[{ pitches: [52, 76], dur: 'whole' }]] }],
    };
    const xml = makeMusicXml(written).replace(
      '</staves>',
      '</staves><transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>',
    );
    const { notes } = buildPerformance(parseScoreText(xml));
    expect(notes.map((n) => n.pitch)).toEqual([40, 64]);
    expect(places(planOf(notes), notes)).toEqual(['6:0', '1:0']);
  });

  it('keeps the written shapes behind a capo, the file’s own included', () => {
    const { notes } = buildPerformance(parseScoreText(makeMusicXml(GUITAR_NECK_STUDY)));
    const written = planOf(notes);
    const capo2 = planOf(notes, { shift: 0, topFret: 22 });
    expect(places(capo2, notes)).toEqual(places(written, notes));
    expect(neckCounts(capo2).given).toBe(5);
  });

  it('works the places out again when no capo keeps the written shapes', () => {
    const perf = buildPerformance(parseScoreText(makeMusicXml(GUITAR_NECK_STUDY)));
    const notes = perf.notes.slice(0, 5);
    const down = planOf(notes, { shift: -1 });
    expect(places(down, notes)).toEqual(['6:7', '5:6', '4:4', '3:4', '2:4']);
    expect(neckCounts(down)).toEqual({ given: 0, guessed: 5, cut: 0, off: 0 });
  });

  it('is right for every note of a piano piece too, on its own string and within reach', () => {
    const { notes } = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50')));
    for (const shift of [-3, 0, 5]) {
      const plan = planOf(notes, { shift });
      expect(plan.spots.size + plan.off.size).toBe(notes.length);
      for (const [n, spot] of plan.spots)
        expect((STANDARD.open[spot.string] ?? 0) + spot.fret).toBe(n.pitch + shift);
      for (const at of notes.map((n) => n.start + 0.001)) {
        const sounding = soundingAt(notes, at, 10);
        const { lit, off } = neckAt(plan, sounding, at);
        expect(new Set(lit.map((s) => s.string)).size).toBe(lit.length);
        expect(reachable(lit)).toBe(true);
        const shown = new Set([...lit, ...off].map((s) => s.note.pitch));
        expect(shown).toEqual(new Set(sounding.map((n) => n.pitch)));
      }
    }
  });
});

describe('the drawn neck', () => {
  const view: NeckView = {
    width: 800,
    height: 117,
    open: STANDARD_TUNING.strings,
    frets: 12,
    capo: 0,
    flats: false,
    roomForOff: true,
    dots: [],
    off: [],
  };

  it('has the thinnest string at the top, frets left to right, and open notes behind the nut', () => {
    const g = neckGeometry(view);
    expect(g.yOf(5)).toBeLessThan(g.yOf(0));
    expect(g.xOf(0)).toBeLessThan(g.nut);
    expect(g.xOf(1)).toBeGreaterThan(g.nut);
    expect(g.xOf(12)).toBeLessThan(g.right);
    expect(neckGeometry({ ...view, roomForOff: false }).right).toBeGreaterThan(g.right);
  });

  it('rings a place from the file in red and a guess in grey, both filled in the part’s colour, and names what does not fit', () => {
    const strokes: string[] = [];
    const fills: string[] = [];
    const texts: string[] = [];
    const state: Record<string, unknown> = {};
    const ctx = new Proxy(state, {
      get(target, prop: string) {
        if (prop === 'stroke') return () => strokes.push(String(target['strokeStyle']));
        if (prop === 'fill') return () => fills.push(String(target['fillStyle']));
        if (prop === 'fillText') return (text: string) => texts.push(text);
        if (prop in target) return target[prop];
        return () => undefined;
      },
      set(target, prop: string, value: unknown) {
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const dot = { string: 1, fret: 3, fill: '#ff5d73', name: 'C' };
    drawNeck(ctx, { ...view, dots: [{ ...dot, given: true }], off: ['C2'] });
    expect(strokes).toContain(FINGER_COLOUR);
    expect(strokes).not.toContain(SUGGESTED_COLOUR);
    expect(fills).toContain('#ff5d73');
    expect(texts).toEqual(expect.arrayContaining(['E', 'A', 'D', 'G', 'B', '12', 'C', 'C2']));
    strokes.length = 0;
    drawNeck(ctx, { ...view, dots: [{ ...dot, given: false }] });
    expect(strokes).toContain(SUGGESTED_COLOUR);
    expect(strokes).not.toContain(FINGER_COLOUR);
  });
});

describe('the frames the neck follows', () => {
  it('gives a new listener the last frame at once, then each new one, until it stops', () => {
    const frames = new FrameFeed();
    frames.emit({ position: 1, lit: [] });
    const seen = vi.fn();
    const stop = frames.listen(seen);
    frames.emit({ position: 2, lit: [] });
    stop();
    frames.emit({ position: 3, lit: [] });
    expect(seen.mock.calls).toEqual([[{ position: 1, lit: [] }], [{ position: 2, lit: [] }]]);
  });
});
