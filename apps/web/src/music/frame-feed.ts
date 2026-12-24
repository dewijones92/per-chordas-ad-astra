import type { PerfNote } from './performance.ts';

export interface Frame {
  position: number;
  lit: readonly PerfNote[];
}

export class FrameFeed {
  private last: Frame | null = null;
  private readonly listeners = new Set<(frame: Frame) => void>();

  readonly emit = (frame: Frame): void => {
    this.last = frame;
    for (const listener of this.listeners) listener(frame);
  };

  listen(listener: (frame: Frame) => void): () => void {
    this.listeners.add(listener);
    if (this.last) listener(this.last);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
