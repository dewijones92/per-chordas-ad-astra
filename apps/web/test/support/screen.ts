import { vi } from 'vitest';

export interface FakeScreen {
  width: number;
  height: number;
  coarse?: boolean;
}

function meets(part: string, screen: FakeScreen): boolean {
  const found = /^\((?<name>[a-z-]+): (?<value>[a-z0-9]+)\)$/.exec(part)?.groups;
  const value = found?.['value'] ?? '';
  switch (found?.['name']) {
    case 'min-width':
      return screen.width >= Number.parseInt(value, 10);
    case 'max-width':
      return screen.width <= Number.parseInt(value, 10);
    case 'max-height':
      return screen.height <= Number.parseInt(value, 10);
    case 'pointer':
    case 'any-pointer':
      return value === (screen.coarse === true ? 'coarse' : 'fine');
    default:
      throw new Error(`The fake screen does not know ${part}`);
  }
}

export const matchesOn =
  (screen: FakeScreen) =>
  (query: string): boolean =>
    query.split(' and ').every((part) => meets(part, screen));

export function fakeScreen(first: FakeScreen): (next: FakeScreen) => void {
  let screen = first;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return matchesOn(screen)(query);
    },
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  }));
  return (next) => {
    screen = next;
    for (const listener of [...listeners]) listener();
  };
}
