import { z } from 'zod';

const LAST_MOMENT_KEY = 'pcaa.report-last-moment.v1';
export const LAST_MOMENT_BYTES = 2 * 1024 * 1024;

const Held = z.object({ key: z.string(), body: z.string() });
type Held = z.infer<typeof Held>;

export function holdForNextStart(held: Held): boolean {
  try {
    localStorage.setItem(LAST_MOMENT_KEY, JSON.stringify(held));
    return true;
  } catch (error) {
    console.warn('dewidebug problem recording did not fit in the quick storage', {
      key: held.key,
      error: String(error),
    });
    return false;
  }
}

export function heldFromLastTime(): Held | null {
  try {
    const held = Held.safeParse(JSON.parse(localStorage.getItem(LAST_MOMENT_KEY) ?? 'null'));
    return held.success ? held.data : null;
  } catch {
    return null;
  }
}

export function letGoOfHeld(key: string): void {
  if (heldFromLastTime()?.key === key) localStorage.removeItem(LAST_MOMENT_KEY);
}
