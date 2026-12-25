import { useMemo } from 'react';
import { notesOfPiece } from '../practice/next-time.ts';
import { useNotesVersion } from '../practice/TimedSession.tsx';
import { savedNextTime } from '../resume/resume.ts';
import { strings, tips, units } from '../strings.ts';

export function NextTimeNotes({ pieceId }: { pieceId: string }) {
  const notesVersion = useNotesVersion();
  const notes = useMemo(() => {
    const own = notesOfPiece(savedNextTime(), pieceId);
    console.info('dewidebug piece page next-time notes', {
      pieceId,
      notes: own.length,
      notesVersion,
    });
    return own;
  }, [pieceId, notesVersion]);
  if (notes.length === 0) return null;
  return (
    <section
      className="next-time-notes"
      data-testid="next-time-notes"
      aria-label={tips.session.pieceNotes}
    >
      <h3 className="next-time-title">{strings.session.pieceNotes}</h3>
      <ul className="next-time-list">
        {notes.map((note) => (
          <li key={note.key} className="next-time-note" data-testid="next-time-note">
            {strings.session.pieceNote(units.itemLabel(note.label), note.text)}
          </li>
        ))}
      </ul>
    </section>
  );
}
