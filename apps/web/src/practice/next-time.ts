import { NEXT_TIME_MAX, todayKeyIsPiece, type NextTimeNote } from '@pcaa/shared';
import { strings, units } from '../strings.ts';

export interface NoteStatus {
  name: string;
  cleared: boolean;
}

export function describeNoteStatus(status: NoteStatus): string {
  if (status.cleared) return strings.session.noteCleared(units.itemLabel(status.name));
  return strings.session.noteSaved(units.itemLabel(status.name));
}

export type NoteAction = { kind: 'save'; text: string } | { kind: 'clear' } | { kind: 'none' };

export interface NextTimeEntry extends NextTimeNote {
  key: string;
}

const isLive = (note: NextTimeNote | undefined): note is NextTimeNote =>
  note !== undefined && note.text !== '';

export function cleanNote(typed: string): string {
  return typed.replace(/\s+/g, ' ').trim().slice(0, NEXT_TIME_MAX).trimEnd();
}

export function finishNote(
  stored: NextTimeNote | undefined,
  typed: string,
  sessionStartedAt: number,
): NoteAction {
  const text = cleanNote(typed);
  if (text !== '') return { kind: 'save', text };
  return isLive(stored) && stored.at < sessionStartedAt ? { kind: 'clear' } : { kind: 'none' };
}

export function editNote(stored: NextTimeNote | undefined, typed: string): NoteAction {
  const text = cleanNote(typed);
  if (text === '') return isLive(stored) ? { kind: 'clear' } : { kind: 'none' };
  return stored?.text === text ? { kind: 'none' } : { kind: 'save', text };
}

export function liveNotes(notes: Record<string, NextTimeNote>): Map<string, NextTimeNote> {
  return new Map(Object.entries(notes).filter(([, note]) => isLive(note)));
}

export function notesOfPiece(
  notes: Record<string, NextTimeNote>,
  pieceId: string,
): NextTimeEntry[] {
  const whole = `piece/${pieceId}`;
  return [...liveNotes(notes)]
    .filter(([key]) => todayKeyIsPiece(key, pieceId))
    .map(([key, note]) => ({ key, ...note }))
    .sort(
      (a, b) =>
        Number(b.key === whole) - Number(a.key === whole) ||
        a.label.localeCompare(b.label) ||
        a.key.localeCompare(b.key),
    );
}
