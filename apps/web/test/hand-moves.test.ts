import { GUITAR_STYLE_WALTZ, makeMscx, makeMusicXml, PIANO_WALTZ } from '@pcaa/fixtures';
import { describe, expect, it } from 'vitest';
import { grandStaff, scoreHands } from '../src/music/grand-staff.ts';
import {
  assignHands,
  handLanes,
  LEFT_OUT,
  partLanes,
  sideOfNote,
  thinOctaves,
  type Hand,
} from '../src/music/hands.ts';
import { handEdits, pickedHands, pinsFor, type PickedHands } from '../src/music/hand-moves.ts';
import { parseScoreText } from '../src/music/load.ts';
import { noteKey } from '../src/music/model.ts';
import { buildPerformance, type PerfNote, type Performance } from '../src/music/performance.ts';
import { toMusicXml } from '../src/music/to-musicxml.ts';

const note = (pitch: number, start: number, end: number, staff = 0): PerfNote => ({
  pitch,
  start,
  end,
  staff,
  velocity: 80,
  bar: 0,
  grace: false,
});

const keyOf = (n: PerfNote): string => {
  if (!n.source) throw new Error('this note has no written source');
  return noteKey(n.source);
};

const byStart = (notes: readonly PerfNote[]) => [...notes].sort((a, b) => a.start - b.start);

function pianoWaltz() {
  const score = parseScoreText(makeMusicXml(PIANO_WALTZ));
  return { score, perf: buildPerformance(score) };
}

function guitarWaltz() {
  const score = parseScoreText(makeMscx(GUITAR_STYLE_WALTZ, '4.50'));
  return { score, perf: buildPerformance(score) };
}

const names = { right: 'R', left: 'L' };
const labels = { right: 'r', left: 'l' };

describe('pinning a note to a hand in the split', () => {
  const chord = () => [60, 64, 67].map((p) => note(p, 0, 1));

  it('with nothing pinned gives exactly the split it gave before', () => {
    let seed = 11;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const notes: PerfNote[] = [];
    for (let beat = 0; beat < 120; beat++) {
      if (beat % 3 === 0) notes.push(note(40 + Math.floor(random() * 12), beat, beat + 3));
      const top = 60 + Math.floor(random() * 14);
      for (let k = 0; k < 1 + Math.floor(random() * 3); k++)
        notes.push(note(top - k * 4, beat, beat + 1));
    }
    const plain = [...assignHands(notes)];
    expect([...assignHands(notes, undefined, new Map())]).toEqual(plain);
    expect([...assignHands(notes, (n) => n.end, new Map())]).toEqual(plain);
  });

  it('keeps the hand a note is pinned to, even where that crosses the hands', () => {
    const [low, high] = [note(36, 0, 1), note(72, 0, 1)];
    const hands = assignHands(
      [low, high],
      undefined,
      new Map<PerfNote, Hand>([
        [low, 'right'],
        [high, 'left'],
      ]),
    );
    expect(hands.get(low)).toBe('right');
    expect(hands.get(high)).toBe('left');
  });

  it('splits the notes around a pin again: a comfortable right-hand chord follows one note moved to the left', () => {
    const notes = chord();
    expect(notes.map((n) => assignHands(notes).get(n))).toEqual(['right', 'right', 'right']);
    const [first] = notes;
    if (!first) throw new Error('fixture');
    const hands = assignHands(notes, undefined, new Map<PerfNote, Hand>([[first, 'left']]));
    expect(notes.map((n) => hands.get(n))).toEqual(['left', 'left', 'left']);
  });

  it('pins only the moment it is in: the chords before and after are split as they were', () => {
    const before = chord().map((n) => ({ ...n, start: n.start - 4, end: n.end - 4 }));
    const pinned = chord();
    const after = chord().map((n) => ({ ...n, start: n.start + 4, end: n.end + 4 }));
    const all = [...before, ...pinned, ...after];
    const first = pinned[0];
    if (!first) throw new Error('fixture');
    const plain = assignHands(all);
    const hands = assignHands(all, undefined, new Map<PerfNote, Hand>([[first, 'left']]));
    expect(pinned.map((n) => hands.get(n))).toEqual(['left', 'left', 'left']);
    for (const n of [...before, ...after]) expect(hands.get(n)).toBe(plain.get(n));
  });

  it('ignores a pin on a note that was left out of the notes it splits (a thinned octave)', () => {
    const { perf } = guitarWaltz();
    const left = thinOctaves(perf.notes);
    const kept = perf.notes.filter((n) => !left.has(n));
    const [thinned] = [...left];
    if (!thinned) throw new Error('nothing was thinned');
    const pins = new Map<PerfNote, Hand>([[thinned, 'right']]);
    const hands = assignHands(kept, undefined, pins);
    expect(hands.has(thinned)).toBe(false);
    expect([...hands]).toEqual([...assignHands(kept)]);
    const lanes = handLanes(hands, names, labels);
    expect(lanes.laneOf(thinned)).toBe(LEFT_OUT);
  });

  it('puts a pinned note in the lane of its hand, so colour, mute and hide follow', () => {
    const { perf } = guitarWaltz();
    const g4 = perf.notes.find((n) => n.pitch === 67);
    if (!g4) throw new Error('fixture');
    const pins = new Map<PerfNote, Hand>([[g4, 'left']]);
    const lanes = handLanes(assignHands(perf.notes, undefined, pins), names, labels);
    expect(lanes.laneOf(g4)).toBe(1);
    expect(lanes.lanes[lanes.laneOf(g4)]?.role).toBe('left');
    expect(sideOfNote(lanes, g4)).toBe('left');
  });
});

describe('pinning a note to a hand in As written', () => {
  it('moves a note of a piano score to the lane whose hand it was given, and leaves the others on their staff', () => {
    const { perf } = pianoWaltz();
    const b4 = perf.notes.find((n) => n.pitch === 71);
    if (!b4) throw new Error('fixture');
    expect(b4.staff).toBe(0);
    const pins = pinsFor(perf.notes, { [keyOf(b4)]: 'left' });
    const lanes = partLanes(perf, pins);
    expect(lanes.lanes[lanes.laneOf(b4)]?.role).toBe('left');
    expect(sideOfNote(lanes, b4)).toBe('left');
    for (const n of perf.notes.filter((x) => x.source && keyOf(x) !== keyOf(b4)))
      expect(lanes.laneOf(n)).toBe(n.staff);
  });

  it('without pins is the lanes it always was', () => {
    const { perf } = pianoWaltz();
    const lanes = partLanes(perf);
    for (const n of perf.notes) expect(lanes.laneOf(n)).toBe(n.staff);
    const first = perf.notes[0];
    if (!first) throw new Error('fixture');
    expect(sideOfNote(lanes, first)).toBe(lanes.lanes[first.staff]?.role);
  });

  it('on parts that are not hands, keeps the lane but changes the side the fingering and chords read', () => {
    const { perf } = guitarWaltz();
    const g4 = perf.notes.find((n) => n.pitch === 67);
    if (!g4) throw new Error('fixture');
    const plain = partLanes(perf);
    expect(sideOfNote(plain, g4)).toBe('right');
    const lanes = partLanes(perf, pinsFor(perf.notes, { [keyOf(g4)]: 'left' }));
    expect(lanes.laneOf(g4)).toBe(g4.staff);
    expect(sideOfNote(lanes, g4)).toBe('left');
  });
});

describe('pinning a note to a hand in the grand staff', () => {
  const staffPitches = (xml: string, staff: string): string[] => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return [...doc.querySelectorAll('note')]
      .filter((n) => n.querySelector('staff')?.textContent === staff && n.querySelector('pitch'))
      .map(
        (n) =>
          `${n.querySelector('step')?.textContent ?? ''}${n.querySelector('octave')?.textContent ?? ''}`,
      );
  };

  it('redraws a note moved to the left hand on the bass staff, and takes it off the treble staff', () => {
    const { score, perf } = guitarWaltz();
    const g4 = perf.notes.find((n) => n.pitch === 67);
    if (!g4) throw new Error('fixture');
    const draw = (pins: Map<PerfNote, Hand>) => {
      const hands = assignHands(perf.notes, undefined, pins);
      const grand = grandStaff(score, scoreHands(score.notes, hands));
      if (!grand.notation) throw new Error('no notation');
      return toMusicXml(grand, grand.notation);
    };
    const plain = draw(new Map());
    expect(staffPitches(plain, '1')).toContain('G4');
    expect(staffPitches(plain, '2')).not.toContain('G4');
    const moved = draw(pinsFor(perf.notes, { [keyOf(g4)]: 'left' }));
    expect(staffPitches(moved, '2')).toContain('G4');
    expect(staffPitches(moved, '1')).not.toContain('G4');
  });
});

describe('what the picked note can do', () => {
  const pick = (
    perf: Performance,
    pitch: number,
    overrides: Record<string, Hand> = {},
    which = 0,
  ): PickedHands | null => {
    const target = byStart(perf.notes.filter((n) => n.pitch === pitch))[which];
    if (!target) throw new Error(`no note ${String(pitch)}`);
    const lanes = partLanes(perf, pinsFor(perf.notes, overrides));
    return pickedHands({ notes: perf.notes, lanes, overrides, key: keyOf(target) });
  };

  it('says which hand the note is in now and which is the other', () => {
    const { perf } = pianoWaltz();
    expect(pick(perf, 71)).toMatchObject({ side: 'right', other: 'left', overridden: false });
    expect(pick(perf, 43)).toMatchObject({ side: 'left', other: 'right', overridden: false });
  });

  it('takes a chord to be the notes struck at the same moment in the same hand', () => {
    const { perf } = pianoWaltz();
    const second = byStart(perf.notes.filter((n) => n.pitch === 59))[0];
    const third = byStart(perf.notes.filter((n) => n.pitch === 62))[0];
    if (!second || !third) throw new Error('fixture');
    const picked = pick(perf, 59);
    expect(picked?.chord).toEqual([keyOf(second), keyOf(third)]);
    expect(picked?.chordOverridden).toEqual([]);
  });

  it('leaves out a note struck at the same moment in the other hand', () => {
    const { perf } = pianoWaltz();
    const picked = pick(perf, 71);
    expect(picked?.chord).toHaveLength(1);
    const bass = pick(perf, 43);
    expect(bass?.chord).toHaveLength(1);
  });

  it('follows what is already moved: a moved note leaves the chord it was in, and shows it is the user’s', () => {
    const { perf } = pianoWaltz();
    const second = byStart(perf.notes.filter((n) => n.pitch === 59))[0];
    const tiedG = byStart(perf.notes.filter((n) => n.pitch === 67))[0];
    if (!second || !tiedG) throw new Error('fixture');
    const overrides: Record<string, Hand> = { [keyOf(second)]: 'right' };
    const moved = pick(perf, 59, overrides);
    expect(moved).toMatchObject({ side: 'right', other: 'left', overridden: true });
    expect(moved?.chord).toEqual([keyOf(second), keyOf(tiedG)]);
    expect(moved?.chordOverridden).toEqual([keyOf(second)]);
    const stayed = pick(perf, 62, overrides);
    expect(stayed).toMatchObject({ side: 'left', overridden: false });
    expect(stayed?.chord).toHaveLength(1);
  });

  it('gives nothing for a note that is not played, such as one that was thinned out', () => {
    const { perf } = guitarWaltz();
    const left = thinOctaves(perf.notes);
    const [thinned] = [...left];
    if (!thinned) throw new Error('nothing was thinned');
    const kept = perf.notes.filter((n) => !left.has(n));
    const lanes = handLanes(assignHands(kept), names, labels);
    expect(pickedHands({ notes: kept, lanes, overrides: {}, key: keyOf(thinned) })).toBeNull();
    expect(pickedHands({ notes: kept, lanes, overrides: {}, key: 's9m9t9p9' })).toBeNull();
  });

  it('reads the hand a pinned note is in from the split when the split is on', () => {
    const { perf } = guitarWaltz();
    const g4 = perf.notes.find((n) => n.pitch === 67);
    if (!g4) throw new Error('fixture');
    const overrides: Record<string, Hand> = { [keyOf(g4)]: 'left' };
    const lanes = handLanes(
      assignHands(perf.notes, undefined, pinsFor(perf.notes, overrides)),
      names,
      labels,
    );
    const picked = pickedHands({ notes: perf.notes, lanes, overrides, key: keyOf(g4) });
    expect(picked).toMatchObject({ side: 'left', other: 'right', overridden: true });
  });
});

describe('the changes a button sends', () => {
  const picked: PickedHands = {
    key: 'b',
    side: 'left',
    other: 'right',
    overridden: true,
    chord: ['a', 'b', 'c'],
    chordOverridden: ['b'],
  };

  it('moves the one note to the other hand', () => {
    expect(handEdits(picked, 'other', 'note')).toEqual([{ note: 'b', hand: 'right' }]);
  });

  it('moves every note of the chord to the other hand, in one list', () => {
    expect(handEdits(picked, 'other', 'chord')).toEqual([
      { note: 'a', hand: 'right' },
      { note: 'b', hand: 'right' },
      { note: 'c', hand: 'right' },
    ]);
  });

  it('puts the one note back to the automatic hand', () => {
    expect(handEdits(picked, 'auto', 'note')).toEqual([{ note: 'b', hand: null }]);
  });

  it('puts back only the chord notes that were moved, so the rest are not written', () => {
    expect(handEdits(picked, 'auto', 'chord')).toEqual([{ note: 'b', hand: null }]);
  });
});

describe('pins from the saved hands', () => {
  it('pins every playing of a written note, so a repeat is split the same way each time', () => {
    const { perf } = pianoWaltz();
    const allB4 = perf.notes.filter((n) => n.pitch === 71);
    const first = byStart(allB4)[0];
    if (!first) throw new Error('fixture');
    const repeated = allB4.filter((n) => keyOf(n) === keyOf(first));
    const elsewhere = allB4.filter((n) => keyOf(n) !== keyOf(first));
    expect(repeated.length).toBeGreaterThan(1);
    expect(elsewhere.length).toBeGreaterThan(0);
    const pins = pinsFor(perf.notes, { [keyOf(first)]: 'left' });
    expect([...pins.keys()].sort((a, b) => a.start - b.start)).toEqual(byStart(repeated));
    expect(new Set(pins.values())).toEqual(new Set(['left']));
  });

  it('is empty with nothing saved, with no hands loaded yet, and for keys that match no note', () => {
    const { perf } = pianoWaltz();
    expect(pinsFor(perf.notes, undefined).size).toBe(0);
    expect(pinsFor(perf.notes, {}).size).toBe(0);
    expect(pinsFor(perf.notes, { s9m9t9p9: 'left' }).size).toBe(0);
  });
});
