import {
  MAX_SOUNDS_AT_ONCE,
  NOT_SUPPORTED,
  type PlayerSample,
  type ProblemSample,
  type SoundSample,
} from '@pcaa/shared';
import { playbackNumbersOf } from '../music/stutter.ts';
import {
  openSounds,
  watchPlayers,
  type MeasuredPlayer,
  type OpenSound,
} from '../sound/open-sounds.ts';
import { LevelTap, louder, type Level } from './level-tap.ts';
import { inMs, numberIn, rounded } from './numbers.ts';
import type { SlowSpells } from './page-watch.ts';
import { PumpCounts } from './pump-counts.ts';

export const LOOK_EVERY_MS = 500;
const LOOKS_PER_SAMPLE = 2;

interface Clock {
  heardAt: number;
  soundAt: number;
}

interface Measured {
  counts: PumpCounts;
  output: AudioNode | null;
  tap: LevelTap | null;
  before: Level | null;
}

export class Sampler {
  private readonly players = new Map<MeasuredPlayer, Measured>();
  private gone: PlayerSample[] = [];
  private readonly clocks = new Map<AudioContext, Clock>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private unwatch: () => void = () => undefined;
  private looks = 0;
  private startedAt = 0;
  private lastSampleAt = 0;

  constructor(
    private readonly onSample: (sample: ProblemSample) => void,
    private readonly slow: SlowSpells,
    private readonly now: () => number = () => performance.now(),
  ) {}

  start(): void {
    this.startedAt = this.now();
    this.lastSampleAt = this.startedAt;
    this.unwatch = watchPlayers({
      sounds: (player) => {
        this.follow(player);
      },
      gone: (player) => {
        this.leave(player);
      },
    });
    this.sample();
    this.timer = setInterval(() => {
      this.look();
    }, LOOK_EVERY_MS);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.unwatch();
    this.listenToAll();
    this.sample();
    for (const player of [...this.players.keys()]) this.leave(player);
    this.gone = [];
    this.clocks.clear();
  }

  private look(): void {
    this.listenToAll();
    this.looks += 1;
    if (this.looks % LOOKS_PER_SAMPLE === 0) this.sample();
  }

  private listenToAll(): void {
    for (const [player, measured] of this.players) this.listen(player, measured);
  }

  private follow(player: MeasuredPlayer): void {
    if (this.players.has(player)) return;
    const counts = new PumpCounts(this.now);
    player.meter = counts;
    const measured: Measured = { counts, output: null, tap: null, before: null };
    this.players.set(player, measured);
    this.listen(player, measured);
  }

  private leave(player: MeasuredPlayer): void {
    const measured = this.players.get(player);
    if (!measured) return;
    this.listen(player, measured);
    const unsaid = playerSample([player, measured]);
    if (saysSomething(unsaid)) this.gone.push(unsaid);
    player.meter = null;
    measured.tap?.remove();
    this.players.delete(player);
  }

  private listen(player: MeasuredPlayer, measured: Measured): void {
    const output = player.output();
    if (measured.output !== output) {
      measured.tap?.look();
      measured.before = levelSoFar(measured);
      measured.tap?.remove();
      measured.output = output;
      measured.tap = output === null ? null : tapOn(output);
    }
    measured.tap?.look();
  }

  private sample(): void {
    const now = this.now();
    const wanted = LOOK_EVERY_MS * LOOKS_PER_SAMPLE;
    const lateMs = Math.max(0, now - this.lastSampleAt - wanted);
    this.lastSampleAt = now;
    const players = [...this.gone, ...[...this.players].map(playerSample)];
    this.gone = [];
    this.onSample({
      atMs: rounded(now - this.startedAt),
      lateMs: rounded(lateMs),
      visible: document.visibilityState === 'visible',
      longTasks: this.slow.takeTasks(),
      longFrames: this.slow.takeFrames(),
      memoryMb: memoryMb(),
      sounds: openSounds()
        .slice(-MAX_SOUNDS_AT_ONCE)
        .map((open) => this.soundSample(open, now)),
      players: players.slice(-MAX_SOUNDS_AT_ONCE),
    });
  }

  private soundSample({ sound, number, ctx }: OpenSound, now: number): SoundSample {
    return {
      sound,
      opened: number,
      state: ctx.state,
      sampleRate: rounded(ctx.sampleRate),
      baseLatencyMs: inMs(numberIn(ctx, 'baseLatency')),
      outputLatencyMs: inMs(numberIn(ctx, 'outputLatency')),
      clockSeconds: rounded(ctx.currentTime, 3),
      clockBehindMs: this.clockBehind(ctx, now),
      playback: playbackNumbersOf(ctx) ?? NOT_SUPPORTED,
    };
  }

  private clockBehind(ctx: AudioContext, now: number): number | null {
    if (ctx.state !== 'running') {
      this.clocks.delete(ctx);
      return null;
    }
    const since = this.clocks.get(ctx);
    if (!since) {
      this.clocks.set(ctx, { heardAt: now, soundAt: ctx.currentTime });
      return 0;
    }
    return rounded(now - since.heardAt - (ctx.currentTime - since.soundAt) * 1000);
  }
}

function tapOn(output: AudioNode): LevelTap | null {
  try {
    return new LevelTap(output);
  } catch (error) {
    console.warn('dewidebug problem recording cannot measure how loud it is', {
      error: String(error),
    });
    return null;
  }
}

function memoryMb(): number | typeof NOT_SUPPORTED {
  const used = numberIn(Reflect.get(performance, 'memory'), 'usedJSHeapSize');
  return used === NOT_SUPPORTED ? NOT_SUPPORTED : rounded(used / 2 ** 20);
}

function levelSoFar({ tap, before }: Measured): Level | null {
  const heard = tap?.take() ?? null;
  return heard && before ? louder(heard, before) : (heard ?? before);
}

const saysSomething = ({ timerTicks, notesScheduled, loudest }: PlayerSample): boolean =>
  timerTicks > 0 || notesScheduled > 0 || (loudest ?? 0) > 0;

function playerSample([player, measured]: [MeasuredPlayer, Measured]): PlayerSample {
  const facts = player.facts();
  const { ticks, worstLateMs, scheduled, inThePast, leastAheadMs } = measured.counts.take();
  const level = levelSoFar(measured);
  measured.before = null;
  return {
    ...facts,
    position: rounded(facts.position, 2),
    speed: rounded(facts.speed, 3),
    timerTicks: ticks,
    timerWorstLateMs: rounded(worstLateMs),
    notesScheduled: scheduled,
    notesInThePast: inThePast,
    leastAheadMs: leastAheadMs === null ? null : rounded(leastAheadMs),
    loudest: level && rounded(level.loudest, 3),
    ceilingReached: level?.ceilingReached ?? null,
  };
}
