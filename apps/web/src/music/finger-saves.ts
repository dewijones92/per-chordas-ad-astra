import type { NoteOverlayDoc } from '@pcaa/shared';

export class NoteOverlaySaves<V extends string> {
  private issued = 0;
  private newest = 0;
  private pending = 0;
  private confirmed: NoteOverlayDoc<V> | undefined;

  begin(shown: NoteOverlayDoc<V> | undefined): number {
    if (this.pending === 0) this.confirmed = shown;
    this.pending++;
    return ++this.issued;
  }

  succeeded(ticket: number, file: string, notes: Record<string, V>): NoteOverlayDoc<V> | null {
    if (ticket > this.newest) {
      this.newest = ticket;
      this.confirmed = { files: { ...(this.confirmed?.files ?? {}), [file]: notes } };
    }
    return this.settle();
  }

  failed(): NoteOverlayDoc<V> | null {
    return this.settle();
  }

  private settle(): NoteOverlayDoc<V> | null {
    this.pending = Math.max(0, this.pending - 1);
    return this.pending === 0 ? (this.confirmed ?? null) : null;
  }
}
