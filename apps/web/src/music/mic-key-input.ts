import { hzToNote, noteLabel } from '../tuner/notes.ts';
import {
  MAX_HZ,
  MIN_CLARITY,
  MIN_HZ,
  openPitchStream,
  type OpenPitchStream,
} from '../tuner/pitch-stream.ts';
import { DEFAULT_VELOCITY, HeldKeys, type KeyHandler, type KeyInput } from './key-input.ts';

export const MIC_LEVEL_FLOOR = 0.01;
export const MIC_CONFIRM_FRAMES = 2;
export const MIC_RELEASE_FRAMES = 3;
export const MIC_DIP_RATIO = 0.7;
export const MIC_RISE_RATIO = 1.4;

export type MicStatus =
  | { state: 'off' }
  | { state: 'asking' }
  | { state: 'listening'; note: string | null }
  | { state: 'unavailable'; error: string };

export type MicNoteEvent =
  | { kind: 'on'; midi: number; hz: number; clarity: number; level: number }
  | { kind: 'off'; midi: number };

export function pitchAs(midi: number, wanted: readonly number[]): number {
  let best: number | null = null;
  for (const pitch of wanted) {
    if ((((pitch - midi) % 12) + 12) % 12 !== 0) continue;
    if (best === null || Math.abs(pitch - midi) < Math.abs(best - midi)) best = pitch;
  }
  return best ?? midi;
}

export class MicNoteTracker {
  private candidate: { midi: number; frames: number } | null = null;
  private sounding: number | null = null;
  private weakFrames = 0;
  private peak = 0;
  private trough = 0;
  private dipped = false;

  frame(hz: number, clarity: number, level: number): MicNoteEvent[] {
    this.followLevel(level);
    const usable =
      clarity >= MIN_CLARITY && level > MIC_LEVEL_FLOOR && hz >= MIN_HZ && hz <= MAX_HZ;
    const reading = usable ? hzToNote(hz) : null;
    if (!reading) return this.weak();
    this.weakFrames = 0;
    const previous = this.candidate;
    const frames = previous !== null && previous.midi === reading.midi ? previous.frames + 1 : 1;
    this.candidate = { midi: reading.midi, frames };
    if (frames < MIC_CONFIRM_FRAMES) return [];
    const struckAgain = this.dipped && level >= this.trough * MIC_RISE_RATIO;
    if (this.sounding === reading.midi && !struckAgain) return [];
    const events: MicNoteEvent[] = [];
    if (this.sounding !== null) events.push({ kind: 'off', midi: this.sounding });
    events.push({ kind: 'on', midi: reading.midi, hz, clarity, level });
    this.sounding = reading.midi;
    this.peak = level;
    this.trough = level;
    this.dipped = false;
    return events;
  }

  reset(): void {
    this.candidate = null;
    this.sounding = null;
    this.weakFrames = 0;
    this.peak = 0;
    this.trough = 0;
    this.dipped = false;
  }

  private followLevel(level: number): void {
    if (this.sounding === null) return;
    if (level > this.peak) {
      if (!this.dipped) {
        this.peak = level;
        this.trough = level;
      }
    } else if (level < this.trough) {
      this.trough = level;
      if (this.trough < this.peak * MIC_DIP_RATIO) this.dipped = true;
    }
  }

  private weak(): MicNoteEvent[] {
    this.candidate = null;
    if (this.sounding === null) return [];
    this.weakFrames += 1;
    if (this.weakFrames < MIC_RELEASE_FRAMES) return [];
    const off: MicNoteEvent = { kind: 'off', midi: this.sounding };
    this.sounding = null;
    this.weakFrames = 0;
    return [off];
  }
}

export class MicKeyInput implements KeyInput {
  private handler: KeyHandler | null = null;
  private close: (() => void) | null = null;
  private session = 0;
  private readonly tracker = new MicNoteTracker();
  private readonly held = new HeldKeys('mic');
  private readonly reported = new Map<number, number>();

  constructor(
    private readonly options: {
      wanted: () => readonly number[];
      onStatus: (status: MicStatus) => void;
      open?: OpenPitchStream;
    },
  ) {}

  start(handler: KeyHandler): void {
    if (this.close) return;
    this.handler = handler;
    const mine = ++this.session;
    this.options.onStatus({ state: 'asking' });
    console.info('dewidebug mic source', { state: 'asking' });
    this.close = (this.options.open ?? openPitchStream)('mic source', {
      onFrame: (hz, clarity, level) => {
        if (mine !== this.session) return;
        for (const event of this.tracker.frame(hz, clarity, level)) this.apply(event);
      },
      onState: (state) => {
        if (mine !== this.session) return;
        if (state.state === 'listening') {
          console.info('dewidebug mic source', { state: 'listening' });
          this.options.onStatus({ state: 'listening', note: null });
          return;
        }
        console.info('dewidebug mic source', { state: 'unavailable', error: state.message });
        this.close = null;
        this.handler = null;
        this.options.onStatus({ state: 'unavailable', error: state.message });
      },
    });
  }

  stop(why = 'stopped'): void {
    this.session += 1;
    const close = this.close;
    this.close = null;
    close?.();
    if (this.handler) this.held.releaseAll(this.handler);
    this.handler = null;
    this.tracker.reset();
    this.reported.clear();
    if (close) console.info('dewidebug mic released', { why });
    this.options.onStatus({ state: 'off' });
  }

  private apply(event: MicNoteEvent): void {
    const handler = this.handler;
    if (!handler) return;
    if (event.kind === 'on') {
      const as = pitchAs(event.midi, this.options.wanted());
      this.reported.set(event.midi, as);
      console.info('dewidebug mic note', {
        midi: event.midi,
        hz: Math.round(event.hz * 10) / 10,
        clarity: Math.round(event.clarity * 100) / 100,
        level: Math.round(event.level * 1000) / 1000,
        as,
      });
      this.held.down(as, DEFAULT_VELOCITY, handler);
      this.options.onStatus({ state: 'listening', note: noteLabel(event.midi) });
      return;
    }
    const as = this.reported.get(event.midi);
    this.reported.delete(event.midi);
    if (as !== undefined) this.held.up(as, handler);
    this.options.onStatus({ state: 'listening', note: null });
  }
}
