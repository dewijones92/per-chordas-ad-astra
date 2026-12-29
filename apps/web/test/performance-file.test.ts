import { describe, expect, it } from 'vitest';
import fixture from '../../../packages/fixtures/audio/invented.performance.json';
import { parsePerformanceFile, performanceOfFile } from '../src/music/performance-file.ts';

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('the list of key presses that comes with a version', () => {
  const file = parsePerformanceFile(bytesOf(fixture));

  it('is played as it is written: every key, how hard, and until when', () => {
    const played = performanceOfFile(file);
    expect(played.duration).toBe(fixture.seconds);
    expect(played.notes).toHaveLength(fixture.notes.length);
    expect(played.notes[1]).toMatchObject({ pitch: 52, start: 0.15, end: 1.9, velocity: 30.5 });
    expect([played.lowest, played.highest]).toEqual([21, 108]);
  });

  it('starts every key on a sample of the piano it was measured on', () => {
    for (const { start } of performanceOfFile(file).notes) {
      const samples = start * 44_100;
      expect(Math.abs(samples - Math.round(samples))).toBeLessThan(1e-6);
    }
  });

  it.each([
    ['another format', { format: 'something-else' }],
    ['another version', { version: 2 }],
    ['another piano', { piano: 'upright' }],
    ['no notes', { notes: [] }],
    ['columns in another order', { columns: ['end', 'start', 'pitch', 'velocity'] }],
    ['a key that does not exist', { notes: [[0, 1, 200, 80]] }],
    ['a note without its loudness', { notes: [[0, 1, 60]] }],
    ['a room louder than the piano', { room: 2 }],
  ])('is refused with %s', (_what, over) => {
    expect(() => parsePerformanceFile(bytesOf({ ...fixture, ...over }))).toThrow();
  });

  it('is refused when it is not JSON at all', () => {
    expect(() => parsePerformanceFile(new TextEncoder().encode('<html>'))).toThrow();
  });
});
