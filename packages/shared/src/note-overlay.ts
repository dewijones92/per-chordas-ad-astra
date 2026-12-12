import type { z } from 'zod';

export interface NoteOverlayDoc<V extends string> {
  files: Record<string, Record<string, V>>;
}

export interface NoteEdit<V extends string> {
  note: string;
  value: V | null;
}

export interface NoteOverlayFile<V extends string> {
  path: string;
  schema: z.ZodType<NoteOverlayDoc<V>>;
}

export interface AppliedNoteEdits<V extends string> {
  doc: NoteOverlayDoc<V>;
  notes: Record<string, V>;
  changed: number;
}

export function applyNoteEdits<V extends string>(
  doc: NoteOverlayDoc<V>,
  file: string,
  edits: readonly NoteEdit<V>[],
): AppliedNoteEdits<V> {
  const previous: Record<string, V> = doc.files[file] ?? {};
  const next = new Map<string, V>(Object.entries(previous));
  let changed = 0;
  for (const { note, value } of edits) {
    if (value === null) {
      if (next.delete(note)) changed++;
    } else if (next.get(note) !== value) {
      next.set(note, value);
      changed++;
    }
  }
  const notes = Object.fromEntries(next);
  const others = Object.fromEntries(Object.entries(doc.files).filter(([name]) => name !== file));
  return {
    doc: { files: next.size > 0 ? { ...others, [file]: notes } : others },
    notes,
    changed,
  };
}
