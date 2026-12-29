import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import { api } from '../src/api/client.ts';
import { keyStory, sharedKey, shiftFor, writtenKeyOf } from '../src/music/key-story.ts';
import { keyName, onThePiano } from '../src/music/keys.ts';

vi.mock('../src/api/client.ts', () => ({ api: { readFile: vi.fn() } }));

const major = (fifths: number) => ({ fifths, minor: false });
const minor = (fifths: number) => ({ fifths, minor: true });
const C = major(0);
const A_MAJOR = major(3);
const E_MINOR = minor(1);

const told = (...story: Parameters<typeof keyStory>) => {
  const { played, from, keysMoved, isOriginalKnown } = keyStory(...story);
  const name = (key: typeof played) => keyName(key.fifths, key.minor);
  return [name(played), name(from), keysMoved, isOriginalKnown];
};

describe('the key you play and where it came from', () => {
  it('counts from the key the composer wrote, however the version got away from it', () => {
    expect(told(C, 0, A_MAJOR)).toEqual(['C major', 'A major', 3, true]);
    expect(told(A_MAJOR, 3, A_MAJOR)).toEqual(['C major', 'A major', 3, true]);
    expect(told(C, -3, A_MAJOR)).toEqual(['A major', 'A major', 0, true]);
    expect(told(E_MINOR, 5, E_MINOR)).toEqual(['A minor', 'E minor', 5, true]);
  });

  it('counts from the written key when nobody said what the original was', () => {
    expect(told(major(1), 0, undefined)).toEqual(['G major', 'G major', 0, false]);
    expect(told(major(1), 5, undefined)).toEqual(['C major', 'G major', 5, false]);
  });

  it('takes major or minor from the original, because many files leave it out', () => {
    expect(told(major(1), 0, E_MINOR)).toEqual(['E minor', 'E minor', 0, true]);
    expect(shiftFor('learning', major(1), E_MINOR)).toBe(5);
  });

  it('says a version put back across half an octave is in the original key', () => {
    const F_SHARP = major(6);
    expect(told(C, -6, F_SHARP)).toEqual(['F♯ major', 'F♯ major', 0, true]);
    expect(told(F_SHARP, -6, C)).toEqual(['C major', 'C major', 0, true]);
    expect(told(F_SHARP, 0, C)).toEqual(['F♯ major', 'C major', -6, true]);
  });

  it('knows an octave apart is still a move', () => {
    expect(told(C, 12, C)).toEqual(['C major', 'C major', 12, true]);
  });
});

describe('moving a version', () => {
  it('goes to C major or A minor, or back to the original, by the shortest way', () => {
    expect(shiftFor('learning', A_MAJOR, A_MAJOR)).toBe(3);
    expect(shiftFor('learning', C, A_MAJOR)).toBe(0);
    expect(shiftFor('original', C, A_MAJOR)).toBe(-3);
    expect(shiftFor('original', A_MAJOR, undefined)).toBe(0);
  });

  it('keeps every key on the piano, an octave away when it would fall off', () => {
    expect([15, 20, 21, 60, 108, 109, 121].map(onThePiano)).toEqual([27, 32, 21, 60, 108, 97, 97]);
  });
});

describe('one key for the whole piece', () => {
  const versions = [{ transpose: 0 }, { transpose: 3 }];

  it('is named only when every version is in it and every version is known', () => {
    expect(sharedKey(versions, [C, A_MAJOR], A_MAJOR)).toEqual(C);
    expect(sharedKey(versions, [C, C], A_MAJOR)).toBeNull();
    expect(sharedKey(versions, [C, undefined], A_MAJOR)).toBeNull();
    expect(sharedKey(versions, [null, A_MAJOR], A_MAJOR)).toBeNull();
    expect(sharedKey([], [], A_MAJOR)).toBeNull();
  });
});

describe('the key a file is written in', () => {
  const at = (tick: number, fifths: number) => ({ tick, fifths, minor: false });

  it('is its first key signature, with a word about any later one', () => {
    expect(writtenKeyOf({ format: 'musicxml', keys: [at(0, 3)] })).toEqual({
      ...A_MAJOR,
      changes: false,
    });
    expect(writtenKeyOf({ format: 'musicxml', keys: [at(0, 3), at(960, 0)] })?.changes).toBe(true);
  });

  it('is C major for notes with no signature, but unknown for a MIDI file that says nothing', () => {
    expect(writtenKeyOf({ format: 'musicxml', keys: [] })).toEqual({ ...C, changes: false });
    expect(writtenKeyOf({ format: 'midi', keys: [] })).toBeNull();
  });
});

describe('reading and remembering the written keys', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(api.readFile).mockReset();
  });
  const fresh = () => import('../src/music/written-keys.ts');
  const waltz = () => new TextEncoder().encode(makeMusicXml(PIANO_WALTZ));

  it('reads each file once, and still knows its key after a reload without reading it', async () => {
    const readFile = vi.fn(() => Promise.resolve(waltz()));
    vi.doMock('../src/api/client.ts', () => ({ api: { readFile } }));
    const first = await fresh();
    first.askForWrittenKey('waltz', 'waltz.mxl');
    first.askForWrittenKey('waltz', 'waltz.mxl');
    await vi.waitFor(() => {
      expect(first.knownWrittenKey('waltz', 'waltz.mxl')).toEqual({ ...major(1), changes: false });
    });
    expect(readFile).toHaveBeenCalledTimes(1);

    vi.resetModules();
    const later = await fresh();
    expect(later.knownWrittenKey('waltz', 'waltz.mxl')).toEqual({ ...major(1), changes: false });
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it('says it could not tell when a file cannot be read, and does not remember that', async () => {
    const readFile = vi.fn(() => Promise.reject(new Error('offline')));
    vi.doMock('../src/api/client.ts', () => ({ api: { readFile } }));
    const keys = await fresh();
    keys.askForWrittenKey('waltz', 'gone.mxl');
    await vi.waitFor(() => {
      expect(keys.knownWrittenKey('waltz', 'gone.mxl')).toBeNull();
    });
    vi.resetModules();
    expect((await fresh()).knownWrittenKey('waltz', 'gone.mxl')).toBeUndefined();
  });
});
