import { MAX_NOTES } from '@pcaa/shared';

export function bothNotes(theirs: string, ...typed: readonly string[]): string | null {
  const texts = [theirs, ...typed].filter((text) => text.trim() !== '');
  if (texts.length < 2) return null;
  const last = texts.pop() ?? '';
  const both = [...texts.map((text) => text.trimEnd()), last].join('\n\n');
  return both.length <= MAX_NOTES ? both : null;
}
