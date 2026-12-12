import { describe, expect, it } from 'vitest';
import {
  A4_MAX,
  A4_MIN,
  droneHz,
  hzToNote,
  midiToHz,
  nearestString,
  noteLabel,
  TUNINGS,
} from '../src/tuner/notes.ts';
import { median } from '../src/ui/numbers.ts';

const standard = TUNINGS[0]!;

describe('the pitch a drone holds for a string', () => {
  it('is each open string of standard tuning at concert pitch', () => {
    const heard = standard.strings.map((_, i) => droneHz(standard, i, 440));
    const expected = [82.4069, 110, 146.8324, 195.9977, 246.9417, 329.6276];
    heard.forEach((hz, i) => {
      expect(hz).toBeCloseTo(expected[i] ?? Number.NaN, 3);
    });
  });

  it('follows the A4 reference: A2 is 108 Hz at 432 and 110.5 Hz at 442', () => {
    expect(droneHz(standard, 1, 432)).toBeCloseTo(108, 6);
    expect(droneHz(standard, 1, 442)).toBeCloseTo(110.5, 6);
    expect(droneHz(standard, 0, 432)).toBeCloseTo(midiToHz(40, 432), 9);
  });

  it('is the string of the chosen tuning, not of standard', () => {
    const dropD = TUNINGS.find((t) => t.id === 'drop-d')!;
    expect(droneHz(dropD, 0, 440)).toBeCloseTo(midiToHz(38, 440), 9);
    expect(droneHz(dropD, 0, 440)).toBeCloseTo(73.4162, 3);
    for (const tuning of TUNINGS) {
      tuning.strings.forEach((midi, i) => {
        expect(droneHz(tuning, i, 438)).toBeCloseTo(midiToHz(midi, 438), 9);
      });
    }
  });

  it('is nothing for a string the tuning does not have', () => {
    expect(droneHz(standard, 6, 440)).toBeNull();
    expect(droneHz(standard, -1, 440)).toBeNull();
    expect(droneHz(standard, 1.5, 440)).toBeNull();
  });

  it('is nothing while the reference is outside the range the A4 box allows', () => {
    expect([A4_MIN, A4_MAX]).toEqual([400, 480]);
    expect(droneHz(standard, 1, A4_MIN)).toBeCloseTo(midiToHz(45, A4_MIN), 9);
    expect(droneHz(standard, 1, A4_MAX)).toBeCloseTo(midiToHz(45, A4_MAX), 9);
    expect(droneHz(standard, 1, A4_MIN - 1)).toBeNull();
    expect(droneHz(standard, 1, A4_MAX + 1)).toBeNull();
    expect(droneHz(standard, 1, 4)).toBeNull();
    expect(droneHz(standard, 1, Number.NaN)).toBeNull();
  });
});

describe('note maths', () => {
  it('names concert A and the open strings of a guitar', () => {
    expect(hzToNote(440)).toMatchObject({ name: 'A', octave: 4, cents: 0 });
    expect(hzToNote(110)).toMatchObject({ name: 'A', octave: 2, midi: 45 });
    expect(hzToNote(82.41)).toMatchObject({ name: 'E', octave: 2 });
    expect(standard.strings.map(noteLabel)).toEqual(['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
  });

  it('reports how sharp or flat a note is in cents', () => {
    expect(hzToNote(445)?.cents).toBeCloseTo(19.6, 0);
    expect(hzToNote(435)?.cents).toBeCloseTo(-19.8, 0);
  });

  it('supports a different reference pitch', () => {
    expect(hzToNote(432, 432)).toMatchObject({ name: 'A', cents: 0 });
    expect(midiToHz(69, 442)).toBe(442);
  });

  it('rejects nonsense input', () => {
    expect(hzToNote(0)).toBeNull();
    expect(hzToNote(Number.NaN)).toBeNull();
    expect(hzToNote(-1)).toBeNull();
  });

  it('finds the nearest string in a tuning', () => {
    expect(nearestString(146.83, standard)).toMatchObject({ index: 2 });
    expect(nearestString(80, standard)?.index).toBe(0);
    expect(nearestString(80, standard)?.cents).toBeLessThan(0);
    expect(nearestString(0, standard)).toBeNull();
  });

  it('takes the median of recent readings to steady the needle', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
