import type { PerformanceFile } from '@pcaa/shared';
import { makeMscx, PIANO_WALTZ, type FixtureScore } from '@pcaa/fixtures';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { interpret } from '../src/music/like-a-person.ts';
import { parseScoreText } from '../src/music/load.ts';
import { matchPerformance } from '../src/music/match-performance.ts';
import { buildPerformance, type PerfNote, type Performance } from '../src/music/performance.ts';

const waltz = parseScoreText(makeMscx(PIANO_WALTZ, '4.50'));
const perf = buildPerformance(waltz);
const written = (p: Performance) => p.notes.map((n) => [n.pitch, n.start, n.end, n.staff, n.bar]);

type Key = PerformanceFile['notes'][number];

const fileOf = (
  notes: readonly Key[],
  limiter: PerformanceFile['limiter'] = [],
): PerformanceFile => ({
  format: 'pcaa-performance',
  version: 1,
  title: 'Invented',
  origin: 'original',
  piano: 'salamander-v3',
  seconds: 60,
  room: 0.2,
  level: 1.2,
  limiter,
  columns: ['start', 'end', 'pitch', 'velocity'],
  notes: [...notes],
});

const pressed = (notes: readonly PerfNote[], late: (n: PerfNote) => number): Key[] => {
  const keys = new Map<string, Key>();
  for (const n of notes)
    keys.set(`${String(n.pitch)}@${n.start.toFixed(3)}`, [
      n.start + late(n),
      n.end + late(n) + 0.3,
      n.pitch,
      n.pitch / 2,
    ]);
  return [...keys.values()];
};

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

describe('playing the score the way a performance went', () => {
  it('takes loudness and length from the performance, and keeps what is written', () => {
    const { notes, matched } = matchPerformance(perf, fileOf(pressed(perf.notes, () => 0.5)));
    expect(matched).toBe(perf.notes.length);
    expect(written({ ...perf, notes })).toEqual(written(perf));
    for (const n of notes) {
      expect(n.velocity).toBe(n.pitch / 2);
      expect(n.soundStart).toBeCloseTo(n.start, 6);
      expect((n.soundEnd ?? 0) - (n.soundStart ?? 0)).toBeCloseTo(n.end - n.start + 0.3, 6);
    }
  });

  it('keeps the hands apart but not the slow drift of the whole performance', () => {
    const late = (n: PerfNote) => 0.5 + n.bar * 0.3 + (n.staff === 0 ? 0.04 : 0);
    const { notes, matched } = matchPerformance(perf, fileOf(pressed(perf.notes, late)));
    expect(matched).toBe(perf.notes.length);
    const apart = notes.map((n) => (n.soundStart ?? 0) - n.start);
    expect(Math.max(...apart.map((a) => Math.abs(a)))).toBeLessThan(0.041);
    const first = notes.filter((n) => n.bar === 0);
    const tune = first.find((n) => n.staff === 0);
    const bass = first.find((n) => n.staff === 1);
    expect((tune?.soundStart ?? 0) - (bass?.soundStart ?? 0)).toBeCloseTo(0.04, 6);
  });

  it('leaves a note nobody played as the score has it, and still finds its neighbours', () => {
    const keys = pressed(perf.notes, () => 0.5);
    const dropped = keys[3];
    const { notes, matched } = matchPerformance(perf, fileOf(keys.filter((k) => k !== dropped)));
    expect(matched).toBe(perf.notes.length - 1);
    const alone = notes.filter((n) => n.soundStart === undefined);
    expect(alone.map((n) => n.pitch)).toEqual([dropped?.[2]]);
    expect(perf.notes).toContain(alone[0]);
  });

  it('moves the level over time along with the notes', () => {
    const file = fileOf(
      pressed(perf.notes, () => 0.5),
      [
        [1, 1],
        [1.5, 0.7],
      ],
    );
    const { sound } = matchPerformance(perf, file);
    expect(sound).toEqual({
      room: 0.2,
      level: 1.2,
      limiter: [
        [0.5, 1],
        [1, 0.7],
      ],
    });
  });

  it('is not used when the list belongs to other music', () => {
    const other = fileOf([[0, 1, 21, 60]]);
    expect(interpret(waltz, perf, other, 'person').played.by).toBe('app');
    const own = fileOf(pressed(perf.notes, () => 0));
    expect(interpret(waltz, perf, own, 'person').played.by).toBe('performance');
    expect(interpret(waltz, perf, own, 'written')).toEqual({
      perf,
      played: { by: 'plain' },
      sound: null,
    });
  });
});

describe('a human touch for a file that says nothing', () => {
  const touched = interpret(waltz, perf, null, 'person');

  it('changes nothing that is drawn or judged', () => {
    expect(touched.played).toEqual({ by: 'app', swell: true, pedal: true });
    expect(written(touched.perf)).toEqual(written(perf));
  });

  it('is the same every time', () => {
    const again = interpret(waltz, buildPerformance(waltz), null, 'person');
    const sounds = (p: Performance) => p.notes.map((n) => [n.velocity, n.soundStart, n.soundEnd]);
    expect(sounds(again.perf)).toEqual(sounds(touched.perf));
    expect(new Set(touched.perf.notes.map((n) => n.velocity)).size).toBeGreaterThan(4);
  });

  it('keeps every note within a few hundredths of a second, and lets the bass ring for the bar', () => {
    for (const n of touched.perf.notes)
      expect(Math.abs((n.soundStart ?? 0) - n.start)).toBeLessThan(0.04);
    const bass = touched.perf.notes[0];
    const bar = perf.bars[0];
    expect(bass?.pitch).toBe(43);
    expect(bass?.soundEnd).toBeGreaterThan((bar?.end ?? 0) - 0.01);
    expect(bass?.soundEnd).toBeLessThan((bar?.end ?? 0) + 0.1);
  });

  it('leaves the pedal alone when the file has its own', () => {
    const pedalled = {
      ...waltz,
      pedals: [{ tick: 0, measure: 0, part: 0, move: 'down' as const }],
    };
    const { played } = interpret(pedalled, buildPerformance(pedalled), null, 'person');
    expect(played).toEqual({ by: 'app', swell: true, pedal: false });
  });

  it('lets loudness written note by note win', () => {
    const loud = { ...waltz, notes: waltz.notes.map((n, i) => ({ ...n, velocity: 50 + (i % 9) })) };
    const own = buildPerformance(loud);
    expect(interpret(loud, own, null, 'person')).toEqual({
      perf: own,
      played: { by: 'file' },
      sound: null,
    });
  });

  it('is for the piano only', () => {
    const tune: FixtureScore = {
      title: 'Invented tune',
      composer: '',
      tempo: 60,
      time: [4, 4],
      fifths: 0,
      parts: [{ name: 'Guitar', staves: 1 }],
      measures: [{ staves: [[{ pitches: [60], dur: 'whole' }]] }],
    };
    const guitar = parseScoreText(makeMscx(tune, '4.50'));
    const plain = buildPerformance(guitar);
    expect(interpret(guitar, plain, null, 'person')).toMatchObject({
      perf: plain,
      played: { by: 'no-piano' },
    });
  });
});
