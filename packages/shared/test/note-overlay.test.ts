import { describe, expect, it } from 'vitest';
import { applyNoteEdits, type NoteOverlayDoc } from '../src/note-overlay.ts';
import {
  FileFingering,
  FileHandMoves,
  Fingering,
  HandMoveChange,
  HandMoves,
  MAX_NOTE_EDITS,
} from '../src/schemas.ts';

type Hand = 'right' | 'left';
const doc = (files: Record<string, Record<string, Hand>>): NoteOverlayDoc<Hand> => ({ files });

describe('one per-note overlay, however many notes change', () => {
  it('sets several notes of one file in one go and leaves other files alone', () => {
    const before = doc({ 'b.mscz': { s0m0t0p60: 'left' } });
    const after = applyNoteEdits(before, 'a.mscz', [
      { note: 's0m0t0p60', value: 'right' },
      { note: 's0m0t0p64', value: 'right' },
    ]);
    expect(after.changed).toBe(2);
    expect(after.notes).toEqual({ s0m0t0p60: 'right', s0m0t0p64: 'right' });
    expect(after.doc).toEqual(
      doc({
        'b.mscz': { s0m0t0p60: 'left' },
        'a.mscz': { s0m0t0p60: 'right', s0m0t0p64: 'right' },
      }),
    );
  });

  it('clears a note with null, and drops the file once it holds nothing', () => {
    const before = doc({ 'a.mscz': { s0m0t0p60: 'left' } });
    const after = applyNoteEdits(before, 'a.mscz', [{ note: 's0m0t0p60', value: null }]);
    expect(after.changed).toBe(1);
    expect(after.notes).toEqual({});
    expect(after.doc).toEqual({ files: {} });
  });

  it('counts only what really changed: the same value again, or clearing what is not there, is nothing', () => {
    const before = doc({ 'a.mscz': { s0m0t0p60: 'left' } });
    const same = applyNoteEdits(before, 'a.mscz', [
      { note: 's0m0t0p60', value: 'left' },
      { note: 's0m0t0p99', value: null },
    ]);
    expect(same.changed).toBe(0);
    expect(same.doc).toEqual(before);
    expect(same.notes).toEqual({ s0m0t0p60: 'left' });
  });

  it('does not touch the document it was given', () => {
    const before = doc({ 'a.mscz': { s0m0t0p60: 'left' } });
    applyNoteEdits(before, 'a.mscz', [{ note: 's0m0t0p60', value: 'right' }]);
    expect(before).toEqual(doc({ 'a.mscz': { s0m0t0p60: 'left' } }));
  });
});

describe('the overlay schemas', () => {
  it('keeps the fingering document exactly as it was saved before hands existed', () => {
    const saved = { files: { 'a.mscz': { s0m4t9600p70: '3', 's0m0t-60p66': '2' } } };
    expect(Fingering.parse(saved)).toEqual(saved);
    expect(FileFingering.parse({ notes: { s0m0t0p60: '1' } })).toEqual({
      notes: { s0m0t0p60: '1' },
    });
    expect(() => Fingering.parse({ files: { 'a.mscz': { s0m0t0p60: '6' } } })).toThrow();
  });

  it('holds a right or left hand per written note, and nothing else', () => {
    const saved = { files: { 'a.mscz': { s0m0t0p60: 'left', s1m2t480p48: 'right' } } };
    expect(HandMoves.parse(saved)).toEqual(saved);
    expect(FileHandMoves.parse({ notes: { s0m0t0p60: 'left' } })).toEqual({
      notes: { s0m0t0p60: 'left' },
    });
    expect(() => HandMoves.parse({ files: { 'a.mscz': { s0m0t0p60: 'both' } } })).toThrow();
    expect(() => HandMoves.parse({ files: { 'a.mscz': { '../evil': 'left' } } })).toThrow();
  });

  it('takes a hand change for one note or a whole chord, each with a label', () => {
    expect(
      HandMoveChange.parse({
        notes: [
          { note: 's0m0t0p60', hand: 'left' },
          { note: 's0m0t0p64', hand: null },
        ],
        label: 'C4 in bar 1 and 1 more',
      }).notes,
    ).toHaveLength(2);
    expect(() => HandMoveChange.parse({ notes: [], label: 'x' })).toThrow();
    expect(() =>
      HandMoveChange.parse({ notes: [{ note: 's0m0t0p60', hand: 'both' }], label: 'x' }),
    ).toThrow();
    expect(() =>
      HandMoveChange.parse({ notes: [{ note: 's0m0t0p60', hand: 'left' }], label: '' }),
    ).toThrow();
    const tooMany = Array.from({ length: MAX_NOTE_EDITS + 1 }, (_, i) => ({
      note: `s0m0t0p${String(i)}`,
      hand: 'left',
    }));
    expect(() => HandMoveChange.parse({ notes: tooMany, label: 'x' })).toThrow();
  });
});
