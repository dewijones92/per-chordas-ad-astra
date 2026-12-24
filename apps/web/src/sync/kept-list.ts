import { z } from 'zod';

export const Backend = z.enum(['local', 'drive']);
export type Backend = z.infer<typeof Backend>;

function readKept<T>(key: string, shape: z.ZodType<T>): T[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item: unknown) => {
      const kept = shape.safeParse(item);
      return kept.success ? [kept.data] : [];
    });
  } catch {
    return [];
  }
}

function keep(key: string, list: readonly unknown[]): void {
  try {
    if (list.length === 0) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(list));
  } catch (error) {
    console.warn('dewidebug kept list: this tab could not keep it across a reload', {
      key,
      error: String(error),
    });
  }
}

export function createKeptList<T>(key: string, shape: z.ZodType<T>) {
  let list: readonly T[] = readKept(key, shape);
  const listeners = new Set<() => void>();
  const askBeforeClosing = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
  };
  const watchClosing = () => {
    if (list.length > 0) window.addEventListener('beforeunload', askBeforeClosing);
    else window.removeEventListener('beforeunload', askBeforeClosing);
  };
  watchClosing();
  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: (): readonly T[] => list,
    change: (next: readonly T[]): void => {
      list = next;
      keep(key, list);
      watchClosing();
      listeners.forEach((l) => {
        l();
      });
    },
  };
}
