import { MAX_NOTES } from '@pcaa/shared';

export function bothNotes(theirs: string, mine: string): string | null {
  if (theirs.trim() === '' || mine.trim() === '') return null;
  const both = `${theirs.trimEnd()}\n\n${mine}`;
  return both.length <= MAX_NOTES ? both : null;
}
