import type { ColdTry } from './schemas.ts';

export function coldDue(stored: Pick<ColdTry, 'day'> | undefined, day: string): boolean {
  return stored === undefined || stored.day < day;
}
