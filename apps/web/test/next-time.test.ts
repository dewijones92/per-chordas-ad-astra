import { NEXT_TIME_MAX, type NextTimeNote } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import {
  cleanNote,
  editNote,
  finishNote,
  liveNotes,
  notesOfPiece,
} from '../src/practice/next-time.ts';

const STARTED = 10_000;
const note = (text: string, at: number, label = 'Etude'): NextTimeNote => ({ text, label, at });

describe('cleanNote', () => {
  it('trims, and folds every run of white space, newlines included, into one space', () => {
    expect(cleanNote('  softer   in the\n middle\t ')).toBe('softer in the middle');
  });

  it('is empty for nothing or only white space', () => {
    expect(cleanNote('')).toBe('');
    expect(cleanNote(' \n\t ')).toBe('');
  });

  it('cuts a long line at the limit and leaves no trailing space', () => {
    expect(NEXT_TIME_MAX).toBe(200);
    expect(cleanNote('x'.repeat(250))).toBe('x'.repeat(200));
    const cut = cleanNote(`${'x'.repeat(199)} y`);
    expect(cut).toBe('x'.repeat(199));
  });
});

describe('finishNote: the line typed at Time’s up, when the item is finished', () => {
  it('saves what was typed, cleaned', () => {
    expect(finishNote(undefined, '  slow  down ', STARTED)).toEqual({
      kind: 'save',
      text: 'slow down',
    });
  });

  it('saves nothing for an empty line when there is no note', () => {
    expect(finishNote(undefined, '', STARTED)).toEqual({ kind: 'none' });
    expect(finishNote(undefined, '   ', STARTED)).toEqual({ kind: 'none' });
  });

  it('clears a note left in an earlier session when the item is finished with no new line', () => {
    expect(finishNote(note('old', STARTED - 1), '', STARTED)).toEqual({ kind: 'clear' });
  });

  it('replaces a note from an earlier session with the new line, not clears it', () => {
    expect(finishNote(note('old', STARTED - 1), 'new', STARTED)).toEqual({
      kind: 'save',
      text: 'new',
    });
  });

  it('keeps a note written earlier in this same session, such as in round one of two', () => {
    expect(finishNote(note('this session', STARTED), '', STARTED)).toEqual({ kind: 'none' });
    expect(finishNote(note('this session', STARTED + 5), '', STARTED)).toEqual({ kind: 'none' });
  });

  it('has nothing to clear for a note that is already cleared', () => {
    expect(finishNote(note('', STARTED - 1), '', STARTED)).toEqual({ kind: 'none' });
  });
});

describe('editNote: a line changed on the summary', () => {
  it('saves a new line, and a changed one', () => {
    expect(editNote(undefined, 'new')).toEqual({ kind: 'save', text: 'new' });
    expect(editNote(note('old', 5), '  newer ')).toEqual({ kind: 'save', text: 'newer' });
  });

  it('does nothing when the line is as it was, however it is spaced', () => {
    expect(editNote(note('softer', 5), ' softer  ')).toEqual({ kind: 'none' });
    expect(editNote(undefined, '  ')).toEqual({ kind: 'none' });
  });

  it('clears the note when the line is emptied, whenever it was written', () => {
    expect(editNote(note('softer', STARTED + 100), '')).toEqual({ kind: 'clear' });
    expect(editNote(note('', 5), '')).toEqual({ kind: 'none' });
  });
});

describe('what is on show', () => {
  const stored: Record<string, NextTimeNote> = {
    'piece/etude': note('whole piece', 5, 'Etude'),
    'etude/a.mscz/b2': note('second bit', 5, '‘Coda’ in Etude'),
    'etude/a.mscz/b1': note('first bit', 5, '‘Run’ in Etude'),
    'etude/a.pdf/bm1': note('', 9, '‘Bars 1-4’ in Etude'),
    'piece/etude-two': note('other piece', 5, 'Etude two'),
    'etude-two/a.mscz/b1': note('other bit', 5, '‘Run’ in Etude two'),
    'piece/a.mscz/b1': note('a piece called piece', 5, '‘Run’ in piece'),
  };

  it('leaves out a cleared note', () => {
    const live = liveNotes(stored);
    expect(live.has('etude/a.pdf/bm1')).toBe(false);
    expect(live.get('piece/etude')?.text).toBe('whole piece');
    expect(live.size).toBe(6);
  });

  it('gives a piece its own notes, the whole piece first, then each item by name', () => {
    expect(notesOfPiece(stored, 'etude').map((n) => n.key)).toEqual([
      'piece/etude',
      'etude/a.mscz/b2',
      'etude/a.mscz/b1',
    ]);
  });

  it('does not mix pieces whose ids only start alike, or a piece called piece', () => {
    expect(notesOfPiece(stored, 'etude-two').map((n) => n.key)).toEqual([
      'piece/etude-two',
      'etude-two/a.mscz/b1',
    ]);
    expect(notesOfPiece(stored, 'piece').map((n) => n.key)).toEqual(['piece/a.mscz/b1']);
  });

  it('is empty for a piece with no note', () => {
    expect(notesOfPiece(stored, 'nothing')).toEqual([]);
  });
});
