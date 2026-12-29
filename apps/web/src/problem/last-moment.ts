export const LAST_MOMENT_BYTES = 2 * 1024 * 1024;
const PREFIX = 'pcaa.report-last-moment.v1.';

export function holdForNextStart(key: string, body: string): boolean {
  try {
    localStorage.setItem(`${PREFIX}${key}`, body);
    return true;
  } catch (error) {
    console.warn('dewidebug problem recording did not fit in the quick storage', {
      key,
      error: String(error),
    });
    return false;
  }
}

export function heldKeys(): string[] {
  try {
    return Object.keys(localStorage)
      .filter((name) => name.startsWith(PREFIX))
      .map((name) => name.slice(PREFIX.length));
  } catch {
    return [];
  }
}

export function heldBody(key: string): string | null {
  try {
    return localStorage.getItem(`${PREFIX}${key}`);
  } catch {
    return null;
  }
}

export function letGoOfHeld(key: string): void {
  try {
    localStorage.removeItem(`${PREFIX}${key}`);
  } catch (error) {
    console.warn('dewidebug problem recording could not be taken out of the quick storage', {
      key,
      error: String(error),
    });
  }
}
