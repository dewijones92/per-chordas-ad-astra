import type { Loop } from './transport.ts';

export interface TakeNote {
  pitch: number;
  velocity: number;
  start: number;
  end: number;
}

export interface TakeStart {
  from: number;
  speed: number;
  loop: Loop | null;
  transpose: number;
}

export interface Take extends TakeStart {
  notes: readonly TakeNote[];
  to: number;
}

interface Held {
  velocity: number;
  start: number;
}

export class TakeRecorder {
  private notes: TakeNote[] = [];
  private readonly held = new Map<number, Held>();
  private started: TakeStart = { from: 0, speed: 1, loop: null, transpose: 0 };
  private recording = false;

  get open(): boolean {
    return this.recording;
  }

  begin(start: TakeStart): void {
    this.started = start;
    this.notes = [];
    this.held.clear();
    this.recording = true;
    console.info('dewidebug take begin', start);
  }

  get count(): number {
    return this.notes.length + this.held.size;
  }

  down(pitch: number, velocity: number, at: number): void {
    if (!this.recording) return;
    this.close(pitch, at);
    this.held.set(pitch, { velocity, start: at });
  }

  up(pitch: number, at: number): void {
    if (!this.recording) return;
    if (!this.held.has(pitch)) {
      console.info('dewidebug take key up with no key down', { pitch, at: at.toFixed(3) });
      return;
    }
    this.close(pitch, at);
  }

  wrap(at: number): void {
    if (!this.recording) return;
    console.info('dewidebug take loop wrapped, keeping only this pass', {
      dropped: this.notes.length,
      held: [...this.held.keys()],
      at: at.toFixed(3),
    });
    this.notes = [];
    for (const [pitch, held] of this.held) this.held.set(pitch, { ...held, start: at });
    this.started = { ...this.started, from: at };
  }

  finish(at: number): Take {
    const stuck = [...this.held.keys()];
    for (const pitch of stuck) this.close(pitch, at);
    const notes = [...this.notes].sort((a, b) => a.start - b.start);
    this.recording = false;
    console.info('dewidebug take finished', {
      notes: notes.length,
      stuck,
      from: this.started.from.toFixed(3),
      to: at.toFixed(3),
      speed: this.started.speed,
    });
    return { ...this.started, notes, to: at };
  }

  private close(pitch: number, at: number): void {
    const held = this.held.get(pitch);
    if (!held) return;
    this.held.delete(pitch);
    this.notes.push({
      pitch,
      velocity: held.velocity,
      start: held.start,
      end: Math.max(held.start, at),
    });
  }
}
