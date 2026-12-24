import type { SetlistEdit } from './edits.ts';

type Listener = () => void;

function createHeldEdits() {
  let held: readonly SetlistEdit[] = [];
  const listeners = new Set<Listener>();
  const change = (next: readonly SetlistEdit[]) => {
    held = next;
    listeners.forEach((l) => {
      l();
    });
  };
  return {
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: (): readonly SetlistEdit[] => held,
    add: (edit: SetlistEdit): void => {
      change([...held, edit]);
    },
    takeAll: (): readonly SetlistEdit[] => {
      const taken = held;
      change([]);
      return taken;
    },
  };
}

export const heldEdits = createHeldEdits();
