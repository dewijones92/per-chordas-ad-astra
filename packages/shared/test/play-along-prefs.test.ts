import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAY_ALONG, PlayAlongPrefs, playModeOf, stepSpeed } from '../src/prefs.ts';

describe('play-along preferences', () => {
  const older = {
    speed: 1,
    loop: null,
    hidden: [],
    muted: [1],
    full: false,
    position: 4,
  };

  it('resolves legacy wait settings and defaults MIDI monitoring to all inputs', () => {
    const legacy = PlayAlongPrefs.parse({ ...older, waitForMe: true });
    expect(legacy).toMatchObject({ playMode: null, midiDevice: null, midiSound: true });
    expect(playModeOf(legacy)).toBe('wait');
    expect(playModeOf(DEFAULT_PLAY_ALONG)).toBe('off');
    expect(playModeOf({ ...legacy, playMode: 'rhythm' })).toBe('rhythm');
    expect(playModeOf({ ...legacy, playMode: 'off' })).toBe('off');
  });

  it('keeps the self-check mode as the saved play mode', () => {
    const saved = PlayAlongPrefs.parse({ ...older, playMode: 'selfcheck' });
    expect(playModeOf(saved)).toBe('selfcheck');
    expect(playModeOf({ ...saved, waitForMe: true })).toBe('selfcheck');
  });

  it('read from before chord names as off, keeping what they held', () => {
    const parsed = PlayAlongPrefs.parse(older);
    expect(parsed.chords).toBe(false);
    expect(parsed.muted).toEqual([1]);
  });

  it('keep chord names on when they were switched on', () => {
    expect(PlayAlongPrefs.parse({ ...older, chords: true }).chords).toBe(true);
  });

  it('read from before the hands as showing them, and keep them off when switched off', () => {
    expect(PlayAlongPrefs.parse(older).hands).toBe(true);
    expect(PlayAlongPrefs.parse({ ...older, hands: false }).hands).toBe(false);
  });

  it('read from before the fretboard as showing it, and keep it off when switched off', () => {
    expect(PlayAlongPrefs.parse(older).fretboard).toBe(true);
    expect(DEFAULT_PLAY_ALONG.fretboard).toBe(true);
    expect(PlayAlongPrefs.parse({ ...older, fretboard: false }).fretboard).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, fretboard: 'yes' }).success).toBe(false);
  });

  it('read from before loop ribbons as showing them, and keep them off when switched off', () => {
    expect(PlayAlongPrefs.parse(older).ribbons).toBe(true);
    expect(DEFAULT_PLAY_ALONG.ribbons).toBe(true);
    expect(PlayAlongPrefs.parse({ ...older, ribbons: false }).ribbons).toBe(false);
  });

  it('read from before rhythm variations as off, keep what was chosen, and refuse another name', () => {
    expect(PlayAlongPrefs.parse(older).rhythmVariation).toBe('off');
    expect(DEFAULT_PLAY_ALONG.rhythmVariation).toBe('off');
    expect(PlayAlongPrefs.parse({ ...older, rhythmVariation: 'longShort' }).rhythmVariation).toBe(
      'longShort',
    );
    expect(PlayAlongPrefs.parse({ ...older, rhythmVariation: 'shortLong' }).rhythmVariation).toBe(
      'shortLong',
    );
    expect(PlayAlongPrefs.safeParse({ ...older, rhythmVariation: 'swing' }).success).toBe(false);
  });

  it('read from before the way of playing as like a person, keep a choice, and refuse another', () => {
    expect(PlayAlongPrefs.parse(older).playStyle).toBe('person');
    expect(DEFAULT_PLAY_ALONG.playStyle).toBe('person');
    expect(PlayAlongPrefs.parse({ ...older, playStyle: 'written' }).playStyle).toBe('written');
    expect(PlayAlongPrefs.safeParse({ ...older, playStyle: 'robot' }).success).toBe(false);
  });

  it('read from before the fixed step as a share of the current speed, and keep fixed when chosen', () => {
    expect(PlayAlongPrefs.parse(older).rampMode).toBe('relative');
    expect(PlayAlongPrefs.parse({ ...older, ramp: true, rampStep: 0.05 }).rampMode).toBe(
      'relative',
    );
    expect(PlayAlongPrefs.parse({ ...older, rampMode: 'fixed' }).rampMode).toBe('fixed');
    expect(PlayAlongPrefs.safeParse({ ...older, rampMode: 'points' }).success).toBe(false);
  });

  it('keeps a speed-up step under half a percent, down to a thousandth of a percent', () => {
    for (const rampStep of [0.001, 0.0025, 0.0005, 0.0175, 0.00001]) {
      expect(PlayAlongPrefs.parse({ ...older, rampStep }).rampStep).toBe(rampStep);
    }
    expect(PlayAlongPrefs.safeParse({ ...older, rampStep: 0 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, rampStep: -0.001 }).success).toBe(false);
  });

  it('read from before the clean-pass gate as off, 90%, one in a row and hold, and keep what was chosen', () => {
    expect(PlayAlongPrefs.parse(older)).toMatchObject({
      cleanGate: false,
      cleanAccuracy: 0.9,
      cleanRuns: 1,
      cleanMiss: 'hold',
    });
    expect(
      PlayAlongPrefs.parse({
        ...older,
        cleanGate: true,
        cleanAccuracy: 0.75,
        cleanRuns: 3,
        cleanMiss: 'back',
      }),
    ).toMatchObject({ cleanGate: true, cleanAccuracy: 0.75, cleanRuns: 3, cleanMiss: 'back' });
    expect(PlayAlongPrefs.safeParse({ ...older, cleanAccuracy: 0.2 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, cleanRuns: 0 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, cleanRuns: 2.5 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, cleanMiss: 'stop' }).success).toBe(false);
  });

  it('read from before growing the loop as off, a bar at a time, from the start, and keep what was chosen', () => {
    expect(PlayAlongPrefs.parse(older)).toMatchObject({
      grow: false,
      growBy: 'bar',
      growDir: 'forward',
    });
    expect(
      PlayAlongPrefs.parse({ ...older, grow: true, growBy: 'beat', growDir: 'backward' }),
    ).toMatchObject({ grow: true, growBy: 'beat', growDir: 'backward' });
    expect(PlayAlongPrefs.safeParse({ ...older, growBy: 'half' }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, growDir: 'inwards' }).success).toBe(false);
  });

  it('read from before shuffling hard bits as three passes each, keep what was chosen, and refuse a count outside 1 to 20', () => {
    expect(PlayAlongPrefs.parse(older).shufflePasses).toBe(3);
    expect(PlayAlongPrefs.parse({ ...older, shufflePasses: 7 }).shufflePasses).toBe(7);
    expect(PlayAlongPrefs.safeParse({ ...older, shufflePasses: 0 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, shufflePasses: 21 }).success).toBe(false);
    expect(PlayAlongPrefs.safeParse({ ...older, shufflePasses: 2.5 }).success).toBe(false);
  });

  it('read from before any-key tapping as off, and keep it on when it was chosen', () => {
    expect(PlayAlongPrefs.parse(older).anyKey).toBe(false);
    expect(PlayAlongPrefs.parse({ ...older, anyKey: true }).anyKey).toBe(true);
    expect(PlayAlongPrefs.safeParse({ ...older, anyKey: 'yes' }).success).toBe(false);
  });

  it('read from before playing from memory as off, and keep it on when it was chosen', () => {
    expect(PlayAlongPrefs.parse(older).fromMemory).toBe(false);
    expect(PlayAlongPrefs.parse({ ...older, fromMemory: true }).fromMemory).toBe(true);
    expect(PlayAlongPrefs.safeParse({ ...older, fromMemory: 'yes' }).success).toBe(false);
  });

  it('have the same defaults as an empty parse of the older shape', () => {
    expect(PlayAlongPrefs.parse({ ...older, muted: [], position: 0 })).toEqual(DEFAULT_PLAY_ALONG);
  });

  it('step the speed to the next half percent either way, also from a speed a loop pass left between them', () => {
    expect(stepSpeed(0.5, 1)).toBe(0.505);
    expect(stepSpeed(0.5, -1)).toBe(0.495);
    expect(stepSpeed(0.55125, 1)).toBe(0.555);
    expect(stepSpeed(0.55125, -1)).toBe(0.55);
    expect(stepSpeed(0.5788, -1)).toBe(0.575);
  });
});
