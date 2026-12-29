import type { MusicRef, PerformanceFile, PerformanceOrigin } from '@pcaa/shared';
import { interpret } from './like-a-person.ts';
import { listenGone, listenStarts } from './one-at-a-time.ts';
import { performanceOfFile, WRITTEN_RATE } from './performance-file.ts';
import type { Performance } from './performance.ts';
import { PianoPlayer, type PlayerEvent } from './player.ts';
import { readPerformance, readPlayedNotes } from './read-performance.ts';
import { openSound } from '../sound/open-sounds.ts';

export type Plays = PerformanceOrigin | 'score';

export type Listened = Pick<MusicRef, 'file' | 'transpose' | 'performance'>;

export interface ListenState {
  phase: 'idle' | 'loading' | 'playing' | 'failed';
  position: number;
  length: number | null;
  piano: { loaded: number; total: number } | null;
  plays: Plays | null;
  stutters: number;
}

const TICK_MS = 200;
const ROOM_FADES_MS = 700;
const LAST_NOTE_FADES_MS = 3000;

let sharedCtx: AudioContext | null = null;
let players = 0;

function wakeSound(): AudioContext {
  sharedCtx ??= openSound('listen', { latencyHint: 'playback', sampleRate: WRITTEN_RATE });
  sharedCtx.resume().catch((error: unknown) => {
    console.warn('dewidebug listen could not wake the sound', { error: String(error) });
  });
  return sharedCtx;
}

function letGo(player: PianoPlayer, afterMs: number): void {
  window.setTimeout(() => {
    player.dispose();
    players -= 1;
    if (players > 0) return;
    sharedCtx?.suspend().catch((error: unknown) => {
      console.info('dewidebug listen sound stayed awake', { error: String(error) });
    });
  }, afterMs);
}

export class Listening {
  private state: ListenState;
  private readonly watchers = new Set<() => void>();
  private request = 0;
  private written: Performance | null = null;
  private played: Promise<PerformanceFile | null> | null = null;
  private transpose: number;
  private player: PianoPlayer | null = null;
  private timer: number | undefined;

  constructor(
    private readonly pieceId: string,
    private readonly version: Listened,
  ) {
    this.transpose = version.transpose;
    this.state = {
      phase: 'idle',
      position: 0,
      length: null,
      piano: null,
      plays: version.performance === undefined ? 'score' : null,
      stutters: 0,
    };
  }

  readonly now = (): ListenState => this.state;

  readonly watch = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  start(): void {
    this.request += 1;
    const request = this.request;
    console.info('dewidebug listen asked for', {
      pieceId: this.pieceId,
      file: this.version.file,
    });
    this.dropPlayer(ROOM_FADES_MS);
    listenStarts(this.stop);
    this.show({ phase: 'loading', piano: null, stutters: 0 });
    try {
      this.begin(request, wakeSound()).catch((error: unknown) => {
        this.fail(request, String(error));
      });
    } catch (error) {
      this.fail(request, String(error));
    }
  }

  readonly stop = (): void => {
    const position = this.player?.position() ?? this.state.position;
    this.player?.pause();
    this.request += 1;
    listenGone(this.stop);
    this.dropPlayer(ROOM_FADES_MS);
    if (this.state.phase !== 'failed') this.show({ phase: 'idle', position });
  };

  seek(wanted: number): void {
    const position = Math.round(wanted * WRITTEN_RATE) / WRITTEN_RATE;
    this.player?.seek(position);
    this.show({ position });
  }

  setTranspose(semitones: number): void {
    if (semitones === this.transpose) return;
    this.transpose = semitones;
    this.player?.setTranspose(semitones);
  }

  async playedNotes(): Promise<PerformanceFile | null> {
    const { performance } = this.version;
    if (performance === undefined) return null;
    this.played ??= readPlayedNotes(this.pieceId, performance);
    const played = await this.played;
    if (!played) this.played = null;
    this.show({ plays: played?.origin ?? 'score' });
    return played;
  }

  private async writtenNotes(): Promise<Performance> {
    if (!this.written) {
      const { score, perf } = await readPerformance(this.pieceId, this.version.file);
      this.written = interpret(score, perf, null, 'person').perf;
    }
    return this.written;
  }

  private async begin(request: number, ctx: AudioContext): Promise<void> {
    const played = await this.playedNotes();
    const perf = played ? performanceOfFile(played) : await this.writtenNotes();
    if (request !== this.request) return;
    const player = new PianoPlayer(
      perf,
      (event) => {
        if (request === this.request) this.heard(request, event);
      },
      {
        ctx,
        wholePiano: true,
        about: { sound: 'listen', pieceId: this.pieceId, version: this.version.file },
        ...(played && { exact: played }),
      },
    );
    players += 1;
    this.player = player;
    player.setTranspose(this.transpose);
    player.seek(this.state.position);
    this.show({ length: perf.duration });
    await player.play();
  }

  private heard(request: number, event: PlayerEvent): void {
    if (event.kind === 'samples') {
      if (event.error !== undefined) this.fail(request, event.error);
      else this.show({ piano: { loaded: event.loaded, total: event.total } });
      return;
    }
    if (event.kind === 'state' && event.playing) {
      this.show({ phase: 'playing', piano: null });
      this.timer = window.setInterval(() => {
        if (this.player) this.show({ position: this.player.position() });
      }, TICK_MS);
      return;
    }
    if (event.kind === 'stutter') this.show({ stutters: event.times });
    if (event.kind !== 'ended') return;
    console.info('dewidebug listen reached the end', { file: this.version.file });
    this.request += 1;
    listenGone(this.stop);
    this.dropPlayer(LAST_NOTE_FADES_MS);
    this.show({ phase: 'idle', position: 0 });
  }

  private fail(request: number, why: string): void {
    if (request !== this.request) return;
    console.warn('dewidebug listen failed', {
      pieceId: this.pieceId,
      file: this.version.file,
      why,
    });
    this.request += 1;
    listenGone(this.stop);
    this.dropPlayer(0);
    this.show({ phase: 'failed', piano: null });
  }

  private dropPlayer(afterMs: number): void {
    window.clearInterval(this.timer);
    const { player } = this;
    this.player = null;
    if (!player) return;
    player.pause();
    letGo(player, afterMs);
  }

  private show(change: Partial<ListenState>): void {
    this.state = { ...this.state, ...change };
    for (const watcher of this.watchers) watcher();
  }
}
