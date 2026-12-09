import { makeMscx, PIANO_WALTZ, type FixtureChord, type FixtureScore } from '@pcaa/fixtures';
import { describe, expect, it } from 'vitest';
import { parseScoreText } from '../src/music/load.ts';
import { buildPerformance, type Performance, type PerfNote } from '../src/music/performance.ts';
import { FIRST_SHARE, findPairs, varyRhythm } from '../src/music/rhythm-variation.ts';
import { Transport } from '../src/music/transport.ts';

interface Spec {
  start: number;
  end: number;
  pitch?: number;
  grace?: boolean;
}

function perfOf(specs: Spec[], opts: { beats?: number; beat?: number; compound?: boolean } = {}) {
  const beats = opts.beats ?? 4;
  const beat = opts.beat ?? 0.5;
  const notes: PerfNote[] = specs
    .map((s) => ({
      pitch: s.pitch ?? 60,
      start: s.start,
      end: s.end,
      staff: 0,
      velocity: 80,
      bar: 0,
      grace: s.grace ?? false,
    }))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const perf: Performance = {
    title: 'Variation fixture',
    notes,
    bars: [{ measure: 0, number: 1, start: 0, end: beats * beat, beats }],
    clicks: Array.from({ length: beats }, (_, k) => ({
      start: k * beat,
      end: k * beat + 0.05,
      kind: k === 0 ? ('bar' as const) : ('beat' as const),
      groove: 'rock' as const,
      beat: k,
      at: 0,
      compound: opts.compound ?? false,
      beatSeconds: beat,
    })),
    staves: [],
    duration: beats * beat,
    lowest: 60,
    highest: 60,
    keyFifths: 0,
    keyMinor: false,
    baseBpm: 120,
    warnings: [],
  };
  return perf;
}

const times = (perf: Performance) => perf.notes.map((n) => [n.start, n.end]);
const close = (rows: number[][]) => rows.map((r) => r.map((v) => Number(v.toFixed(6))));

describe('rhythm variation', () => {
  it('leaves the performance itself alone when it is off', () => {
    const perf = perfOf([
      { start: 0, end: 0.25 },
      { start: 0.25, end: 0.5 },
    ]);
    const off = varyRhythm(perf, 'off');
    expect(off.perf).toBe(perf);
    expect(off.pairs).toEqual([]);
    expect(off.warp(0.3)).toBe(0.3);
    expect(off.unwarp(0.3)).toBe(0.3);
  });

  it('plays a pair of eighths long then short, the first three quarters of the pair', () => {
    const perf = perfOf([
      { start: 0, end: 0.25 },
      { start: 0.25, end: 0.5 },
    ]);
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.pairs).toEqual([{ from: 0, mid: 0.25, movedTo: 0.375, to: 0.5 }]);
    expect(close(times(varied.perf))).toEqual([
      [0, 0.375],
      [0.375, 0.5],
    ]);
  });

  it('plays a pair of eighths short then long, the first a quarter of the pair', () => {
    const perf = perfOf([
      { start: 0, end: 0.25 },
      { start: 0.25, end: 0.5 },
    ]);
    expect(close(times(varyRhythm(perf, 'shortLong').perf))).toEqual([
      [0, 0.125],
      [0.125, 0.5],
    ]);
  });

  it('pairs sixteenths two by two, each pair keeping its own half beat', () => {
    const perf = perfOf(
      [0, 0.125, 0.25, 0.375].map((start) => ({ start, end: start + 0.125 })),
      { beats: 1 },
    );
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.facts).toMatchObject({ pairs: 2, beatsPaired: 1 });
    expect(close(times(varied.perf))).toEqual([
      [0, 0.1875],
      [0.1875, 0.25],
      [0.25, 0.4375],
      [0.4375, 0.5],
    ]);
  });

  it('pairs each beat of a bar on its own', () => {
    const perf = perfOf(
      [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((start) => ({ start, end: start + 0.25 })),
    );
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.facts).toMatchObject({ beats: 4, beatsPaired: 4, pairs: 4 });
    expect(varied.perf.notes.map((n) => Number(n.start.toFixed(6)))).toEqual([
      0, 0.375, 0.5, 0.875, 1, 1.375, 1.5, 1.875,
    ]);
  });

  it('leaves an odd note out and pairs the others', () => {
    const perf = perfOf(
      [0, 0.125, 0.25].map((start) => ({ start, end: start + 0.125 })),
      { beats: 1 },
    );
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.pairs).toHaveLength(1);
    expect(close(times(varied.perf))).toEqual([
      [0, 0.1875],
      [0.1875, 0.25],
      [0.25, 0.375],
    ]);
  });

  it('leaves unequal neighbours alone, like a dotted eighth and a sixteenth', () => {
    const perf = perfOf(
      [
        { start: 0, end: 0.375 },
        { start: 0.375, end: 0.5 },
      ],
      { beats: 1 },
    );
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.perf).toBe(perf);
    expect(varied.facts.refused['unequal slots']).toBeGreaterThan(0);
  });

  it('leaves triplets alone, in a simple beat', () => {
    const third = 0.5 / 3;
    const perf = perfOf(
      [0, third, 2 * third].map((start) => ({ start, end: start + third })),
      { beats: 1 },
    );
    const varied = varyRhythm(perf, 'shortLong');
    expect(varied.perf).toBe(perf);
    expect(varied.facts.refused['not a binary share of the beat']).toBeGreaterThan(0);
  });

  it('counts a chord as one onset and moves all of its notes together', () => {
    const perf = perfOf([
      { start: 0, end: 0.25, pitch: 60 },
      { start: 0, end: 0.25, pitch: 64 },
      { start: 0.25, end: 0.5, pitch: 60 },
      { start: 0.25, end: 0.5, pitch: 64 },
    ]);
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.pairs).toHaveLength(1);
    expect(close(times(varied.perf))).toEqual([
      [0, 0.375],
      [0, 0.375],
      [0.375, 0.5],
      [0.375, 0.5],
    ]);
    expect(varied.perf.notes.map((n) => n.pitch)).toEqual([60, 64, 60, 64]);
  });

  it('keeps a held note held, and ends a note tied over the beat where it ended', () => {
    const perf = perfOf([
      { start: 0, end: 0.5, pitch: 40 },
      { start: 0, end: 0.25, pitch: 72 },
      { start: 0.25, end: 0.75, pitch: 74 },
    ]);
    const varied = varyRhythm(perf, 'longShort');
    const bass = varied.perf.notes.find((n) => n.pitch === 40);
    const tied = varied.perf.notes.find((n) => n.pitch === 74);
    expect([bass?.start, bass?.end]).toEqual([0, 0.5]);
    expect(tied?.start).toBeCloseTo(0.375, 9);
    expect(tied?.end).toBeCloseTo(0.75, 9);
  });

  it('never pairs two notes that sit in different beats', () => {
    const perf = perfOf([
      { start: 0.25, end: 0.5 },
      { start: 0.5, end: 0.75 },
    ]);
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.perf).toBe(perf);
    expect(varied.facts.beatsTooSparse).toBe(4);
  });

  it('does not count a grace note as an onset, but moves it with the notes around it', () => {
    const perf = perfOf([
      { start: 0, end: 0.25, pitch: 60 },
      { start: 0.25, end: 0.25 + 0.03, pitch: 62, grace: true },
      { start: 0.25, end: 0.5, pitch: 64 },
    ]);
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.pairs).toHaveLength(1);
    expect(varied.perf.notes.find((n) => n.grace)?.start).toBeCloseTo(0.375, 9);
  });

  it('pairs sixteenths in a compound beat but not its eighths', () => {
    const eighths = perfOf(
      [0, 0.25, 0.5].map((start) => ({ start, end: start + 0.25 })),
      { beats: 1, beat: 0.75, compound: true },
    );
    expect(varyRhythm(eighths, 'longShort').perf).toBe(eighths);
    const sixteenths = perfOf(
      [0, 0.125, 0.25, 0.375, 0.5, 0.625].map((start) => ({ start, end: start + 0.125 })),
      { beats: 1, beat: 0.75, compound: true },
    );
    const varied = varyRhythm(sixteenths, 'longShort');
    expect(varied.facts.pairs).toBe(3);
    expect(varied.perf.notes[1]?.start).toBeCloseTo(0.1875, 9);
  });

  it('refuses a pair that does not start on its own grid, and pairs the notes after it', () => {
    const perf = perfOf(
      [0.125, 0.25, 0.375].map((start) => ({ start, end: start + 0.125 })),
      { beats: 1 },
    );
    const { pairs, facts } = findPairs(perf, 'longShort');
    expect(facts.refused['off the beat grid']).toBe(1);
    expect(pairs).toEqual([{ from: 0.25, mid: 0.375, movedTo: 0.4375, to: 0.5 }]);
  });

  it('warps monotonically, fixing every pair start and end, and unwarps what it warped', () => {
    const perf = perfOf(
      [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((start) => ({ start, end: start + 0.25 })),
    );
    for (const mode of ['longShort', 'shortLong'] as const) {
      const varied = varyRhythm(perf, mode);
      for (const pair of varied.pairs) {
        expect(varied.warp(pair.from)).toBeCloseTo(pair.from, 9);
        expect(varied.warp(pair.to)).toBeCloseTo(pair.to, 9);
        expect(varied.warp(pair.mid)).toBeCloseTo(pair.movedTo, 9);
        expect(varied.unwarp(pair.movedTo)).toBeCloseTo(pair.mid, 9);
      }
      let last = -1;
      for (let t = 0; t <= 2; t += 0.0125) {
        const w = varied.warp(t);
        expect(w).toBeGreaterThanOrEqual(last);
        last = w;
        expect(varied.unwarp(w)).toBeCloseTo(t, 9);
      }
    }
  });

  it('shares bars, clicks and the length, so written bars and loops do not move', () => {
    const perf = perfOf([
      { start: 0, end: 0.25 },
      { start: 0.25, end: 0.5 },
    ]);
    const varied = varyRhythm(perf, 'longShort').perf;
    expect(varied).not.toBe(perf);
    expect(varied.bars).toBe(perf.bars);
    expect(varied.clicks).toBe(perf.clicks);
    expect(varied.duration).toBe(perf.duration);
    expect(perf.notes[1]?.start).toBe(0.25);
  });

  it('builds once per performance and variation', () => {
    const perf = perfOf([
      { start: 0, end: 0.25 },
      { start: 0.25, end: 0.5 },
    ]);
    expect(varyRhythm(perf, 'longShort')).toBe(varyRhythm(perf, 'longShort'));
    expect(varyRhythm(perf, 'shortLong')).not.toBe(varyRhythm(perf, 'longShort'));
  });

  it('gives each variation its own share of the pair', () => {
    expect(FIRST_SHARE).toEqual({ longShort: 0.75, shortLong: 0.25 });
  });
});

describe('swapping the notes of a transport', () => {
  it('reports whether anything changed, and plays the new notes from the next play', () => {
    const written = perfOf([
      { start: 0, end: 0.25, pitch: 60 },
      { start: 0.25, end: 0.5, pitch: 62 },
    ]);
    const varied = varyRhythm(written, 'longShort').perf;
    const transport = new Transport(written.notes, written.duration);
    expect(transport.setNotes(written.notes)).toBe(false);
    expect(transport.setNotes(varied.notes)).toBe(true);
    transport.play(0);
    const starts = transport.pump(0, 1, () => true).map((s) => Number(s.note.start.toFixed(6)));
    expect(starts).toEqual([0, 0.375]);
  });
});

describe('rhythm variation on a parsed score', () => {
  const eighths = (pitch: number): FixtureChord[] =>
    Array.from({ length: 8 }, () => ({ pitches: [pitch], dur: 'eighth' as const }));
  const score: FixtureScore = {
    title: 'Eighths',
    tempo: 120,
    time: [4, 4],
    fifths: 0,
    parts: [{ name: 'Piano', staves: 1 }],
    measures: [{ staves: [eighths(60)] }, { staves: [eighths(62)] }],
  };
  const perf = buildPerformance(parseScoreText(makeMscx(score, '4.50')));

  it('re-times every pair of eighths in every beat of both bars', () => {
    expect(perf.notes).toHaveLength(16);
    const varied = varyRhythm(perf, 'longShort');
    expect(varied.facts).toMatchObject({ pairs: 8, beatsPaired: 8 });
    const starts = varied.perf.notes.map((n) => Number(n.start.toFixed(6)));
    expect(starts.slice(0, 8)).toEqual([0, 0.375, 0.5, 0.875, 1, 1.375, 1.5, 1.875]);
    expect(varied.perf.notes.map((n) => n.source)).toEqual(perf.notes.map((n) => n.source));
  });

  it('keeps the bar lines exactly where they were', () => {
    const varied = varyRhythm(perf, 'shortLong').perf;
    expect(varied.bars.map((b) => [b.start, b.end])).toEqual(
      perf.bars.map((b) => [b.start, b.end]),
    );
    for (const n of varied.notes) {
      const bar = varied.bars[n.bar];
      expect(n.start).toBeGreaterThanOrEqual((bar?.start ?? 0) - 1e-9);
      expect(n.start).toBeLessThan((bar?.end ?? 0) + 1e-9);
    }
  });

  it('changes nothing in a waltz made of quarters, a triplet and a grace note', () => {
    const waltz = buildPerformance(parseScoreText(makeMscx(PIANO_WALTZ, '4.50')));
    const varied = varyRhythm(waltz, 'longShort');
    expect(varied.perf).toBe(waltz);
    expect(varied.facts.beats).toBeGreaterThan(0);
    expect(varied.facts.pairs).toBe(0);
  });
});
