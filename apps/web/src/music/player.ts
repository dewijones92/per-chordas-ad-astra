import {
  DEFAULT_GAP_CLICK,
  type CountIn,
  type GapClick,
  type PerBeat,
  type Subdivision,
} from '@pcaa/shared';
import { clickGapSilent, gapAnchorBar } from './gap-click.ts';
import {
  barAt,
  countInFor,
  type PerfClick,
  type PerfNote,
  type Performance,
} from './performance.ts';
import { layerLoadDecision, layersStillToLoad, middleLayerName } from './layer-loading.ts';
import { chooseSample, gainFor, SampleManifest, sampleFile } from './samples.ts';
import { playClick } from '../metronome/click.ts';
import { countInClicks, type CountInPlan } from '../metronome/count-in.ts';
import { countInHits } from '../drums/grooves.ts';
import { clickIsHeard, hitsForClick, levelAt, timeHits, type TimedHit } from './click-hits.ts';
import { playDrum } from '../drums/voices.ts';
import type { Take, TakeNote } from './take.ts';
import {
  START_LEAD_SECONDS,
  Transport,
  type Loop,
  type PassAhead,
  type Ramp,
  type WrapDecision,
} from './transport.ts';

const SAMPLE_BASE = `${import.meta.env.BASE_URL}piano/`;
const PUMP_MS = 25;
const HORIZON_SECONDS = 0.15;
const RELEASE_TIME_CONSTANT = 0.09;
const BEAT_VOLUME = 0.8;
const HOLD_SLACK_SECONDS = 1e-3;

interface Voice {
  source: AudioScheduledSourceNode;
  gain: GainNode;
  ends: number;
}

let manifestPromise: Promise<SampleManifest> | null = null;
const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<void>>();

function loadManifest(): Promise<SampleManifest> {
  manifestPromise ??= fetch(`${SAMPLE_BASE}manifest.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${String(r.status)} ${r.statusText}`);
      return r.json();
    })
    .then((json: unknown) => SampleManifest.parse(json))
    .catch((error: unknown) => {
      manifestPromise = null;
      throw error;
    });
  return manifestPromise;
}

async function loadLayer(
  ctx: BaseAudioContext,
  manifest: SampleManifest,
  layer: string,
): Promise<void> {
  await Promise.all(
    manifest.pitches.map(async (pitch) => {
      const file = sampleFile(manifest, pitch, layer);
      if (buffers.has(file)) return;
      let pending = loading.get(file);
      if (!pending) {
        pending = fetch(`${SAMPLE_BASE}${file}`)
          .then((r) => {
            if (!r.ok) throw new Error(`${String(r.status)} ${file}`);
            return r.arrayBuffer();
          })
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            buffers.set(file, buffer);
          })
          .catch((error: unknown) => {
            loading.delete(file);
            throw error;
          });
        loading.set(file, pending);
      }
      await pending;
    }),
  );
}

export interface PlayGate {
  limit(): number | null;
  wrapped(ended: Loop, next: Loop): void;
  looped(ended: Loop, next: Loop): void;
  held(at: number): void;
  ended(): void;
}

export type WrapPlanner = (wrapCtx: number, speed: number, loop: Loop) => WrapDecision | null;

export type PlayerEvent =
  | { kind: 'state'; playing: boolean }
  | { kind: 'samples'; loaded: number; total: number; error?: string; waiting?: boolean }
  | { kind: 'ended' }
  | { kind: 'loop'; position: number; speed: number };

function keep(nodes: Set<AudioScheduledSourceNode>, node: AudioScheduledSourceNode): void {
  nodes.add(node);
  node.addEventListener('ended', () => {
    nodes.delete(node);
  });
}

function stopAll(nodes: Set<AudioScheduledSourceNode>, at: number): void {
  if (nodes.size > 0) console.info('dewidebug play-along clicks cancelled', { count: nodes.size });
  for (const node of nodes) {
    try {
      node.stop(at);
    } catch (error) {
      console.info('dewidebug play-along click already stopped', { error: String(error) });
    }
  }
  nodes.clear();
}

export class PianoPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private manifest: SampleManifest | null = null;
  private preparing: Promise<void> | null = null;
  private extraLayers: {
    ctx: BaseAudioContext;
    manifest: SampleManifest;
    layers: string[];
    total: number;
  } | null = null;
  private readonly transport: Transport<PerfNote>;
  private readonly clicks: Transport<PerfClick>;
  private takeTransport: Transport<TakeNote> | null = null;
  private replaying = false;
  private clickOn = false;
  private countIn: CountIn = 0;
  private perBeat: PerBeat = 'auto';
  private lastLevel: Subdivision | null = null;
  private drums = false;
  private gap: GapClick = DEFAULT_GAP_CLICK;
  private gapFromSong = 0;
  private gapWasSilent = false;
  private readonly perf: Performance;
  private timer: number | undefined;
  private voices = new Set<Voice>();
  private countInClicks = new Set<AudioScheduledSourceNode>();
  private trackClicks = new Set<AudioScheduledSourceNode>();
  private include: (note: PerfNote) => boolean = () => true;
  private transpose = 0;
  private fallbackLogged = false;
  private startRequest = 0;
  private passListener: (speed: number, loop: Loop) => void = () => undefined;
  private wrapPlanner: WrapPlanner | null = null;
  private planned: { key: string; decision: WrapDecision } | null = null;
  private startingNow = false;
  private gate: PlayGate | null = null;
  private heldAt: number | null = null;
  private readonly liveVoices = new Set<Voice>();
  private readonly liveKeys = new Map<number, Voice>();
  private sustained = false;
  private liveSound = true;
  private readonly sustainedKeys = new Set<number>();
  private readonly pendingKeys = new Map<number, symbol>();
  private readonly wantedKeys = new Set<number>();

  constructor(
    perf: Performance,
    private readonly onEvent: (event: PlayerEvent) => void,
  ) {
    this.perf = perf;
    this.transport = new Transport(perf.notes, perf.duration);
    this.clicks = new Transport(perf.clicks, perf.duration);
    const lead = (song: number, speed: number) => {
      const count = countInFor(this.perf, song, speed, this.countIn);
      return count ? count.beats * count.seconds : 0;
    };
    this.transport.loopLead = lead;
    this.clicks.loopLead = lead;
    this.transport.onWrap = (at, seconds, ended, next) => {
      this.liveGate?.wrapped(ended, next);
      if (seconds > 0) this.countInAt(at, this.transport.loop?.start ?? 0, this.transport.speed);
    };
  }

  private both(
    apply: (t: Transport<PerfNote> | Transport<PerfClick> | Transport<TakeNote>) => void,
  ): void {
    apply(this.transport);
    apply(this.clicks);
    if (this.replaying && this.takeTransport) apply(this.takeTransport);
  }

  get playing(): boolean {
    return this.transport.playing;
  }

  get replayingTake(): boolean {
    return this.replaying;
  }

  async replayTake(take: Take): Promise<void> {
    this.halt();
    const mine = new Transport<TakeNote>(take.notes, this.perf.duration);
    mine.speed = this.transport.speed;
    mine.loop = this.transport.loop;
    mine.loopLead = this.transport.loopLead;
    this.takeTransport = mine;
    this.replaying = true;
    this.planned = null;
    this.both((t) => {
      t.wrapPlan = (wrapCtx, speed, loop) => this.planWrap(wrapCtx, speed, loop);
    });
    console.info('dewidebug take replay', {
      notes: take.notes.length,
      from: take.from.toFixed(3),
      to: take.to.toFixed(3),
      speed: this.transport.speed,
      loop: this.transport.loop,
    });
    this.seek(take.from);
    await this.play();
    if (!this.transport.playing && this.heldAt === null) this.endReplay();
  }

  private endReplay(): void {
    if (!this.replaying) return;
    console.info('dewidebug take replay ended');
    this.replaying = false;
    this.takeTransport = null;
    this.setWrapPlanner(this.wrapPlanner);
  }

  get starting(): boolean {
    return this.startingNow;
  }

  get held(): boolean {
    return this.heldAt !== null;
  }

  private get wrapPending(): boolean {
    return this.transport.wrapScheduled;
  }

  get active(): boolean {
    return this.transport.playing || this.heldAt !== null;
  }

  get judging(): boolean {
    if (this.replaying) return false;
    const ctx = this.ctx;
    return this.heldAt !== null || (ctx !== null && this.transport.running(ctx.currentTime));
  }

  private get liveGate(): PlayGate | null {
    return this.replaying ? null : this.gate;
  }

  startPosition(): number {
    return this.transport.startPoint();
  }

  setGate(gate: PlayGate | null): void {
    this.gate = gate;
    const limit = gate ? () => (this.replaying ? null : gate.limit()) : null;
    this.transport.limit = limit;
    this.clicks.limit = limit;
    console.info('dewidebug play-along gate', { on: gate !== null, held: this.heldAt });
    if (!gate && this.heldAt !== null) this.release();
  }

  release(): void {
    const ctx = this.ctx;
    if (this.heldAt === null || !ctx) return;
    console.info('dewidebug play-along released from the held note', { at: this.heldAt });
    this.heldAt = null;
    const now = ctx.currentTime;
    this.both((t) => {
      t.play(now);
    });
    this.startPump();
  }

  get speed(): number {
    return this.transport.speed;
  }

  position(): number {
    return this.transport.songAt(this.ctx?.currentTime ?? 0);
  }

  audioTime(): number {
    return this.ctx?.currentTime ?? 0;
  }

  prepare(): Promise<void> {
    if (this.preparing) {
      console.info('dewidebug play-along piano already getting ready; sharing that');
      return this.preparing;
    }
    const running = this.prepareOnce().finally(() => {
      this.preparing = null;
    });
    this.preparing = running;
    return running;
  }

  private async prepareOnce(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.manifest) return;
    try {
      this.manifest = await loadManifest();
      const manifest = this.manifest;
      const total = manifest.pitches.length * manifest.layers.length;
      const ctx = this.ctx;
      const middle = middleLayerName(manifest);
      await loadLayer(ctx, manifest, middle);
      console.info('dewidebug play-along piano samples ready (middle layer)', {
        layer: middle,
        buffers: buffers.size,
      });
      this.extraLayers = {
        ctx,
        manifest,
        layers: layersStillToLoad(manifest, (file) => buffers.has(file)),
        total,
      };
      this.releaseExtraLayers('prepared');
    } catch (error) {
      console.warn('dewidebug play-along samples unavailable; using a simple synth', {
        error: String(error),
      });
      this.onEvent({ kind: 'samples', loaded: 0, total: 0, error: String(error) });
    }
  }

  private releaseExtraLayers(moment: 'prepared' | 'paused' | 'ended' | 'key' | 'cancelled'): void {
    const extra = this.extraLayers;
    if (!extra) return;
    const busy = this.active || this.startingNow;
    const decision = layerLoadDecision(extra.layers.length, busy);
    console.info('dewidebug play-along extra piano layers', {
      moment,
      decision,
      layers: extra.layers,
      busy,
      playing: this.transport.playing,
      held: this.heldAt !== null,
      starting: this.startingNow,
      loaded: buffers.size,
      total: extra.total,
    });
    if (decision === 'wait') {
      this.onEvent({ kind: 'samples', loaded: buffers.size, total: extra.total, waiting: true });
      return;
    }
    this.extraLayers = null;
    this.onEvent({ kind: 'samples', loaded: buffers.size, total: extra.total });
    if (decision === 'none') return;
    Promise.all(extra.layers.map((layer) => loadLayer(extra.ctx, extra.manifest, layer))).then(
      () => {
        console.info('dewidebug play-along piano samples ready (all layers)', {
          buffers: buffers.size,
        });
        this.onEvent({ kind: 'samples', loaded: buffers.size, total: extra.total });
      },
      (error: unknown) => {
        console.warn('dewidebug play-along extra sample layers failed', { error: String(error) });
      },
    );
  }

  setCountIn(count: CountIn): void {
    this.countIn = count;
    console.info('dewidebug play-along count-in', { count });
  }

  private countInAt(start: number, from: number, speed: number): CountInPlan | null {
    const ctx = this.ctx;
    const master = this.master;
    const count = countInFor(this.perf, from, speed, this.countIn);
    if (!ctx || !master || !count) return null;
    for (const click of countInClicks(start, count)) {
      if (this.drums)
        this.playHits(
          this.countInClicks,
          countInHits(click.index === 0).map((hit) => ({ hit, at: click.at })),
        );
      else keep(this.countInClicks, playClick(ctx, master, click.at, click.kind));
    }
    console.info('dewidebug play-along count-in clicks', {
      at: start.toFixed(3),
      from: from.toFixed(2),
      beats: count.beats,
      seconds: count.seconds.toFixed(3),
    });
    return count;
  }

  async play(): Promise<void> {
    const request = ++this.startRequest;
    this.startingNow = true;
    try {
      await this.prepare();
    } finally {
      if (request === this.startRequest) this.startingNow = false;
    }
    if (request !== this.startRequest) {
      console.info('dewidebug play-along start cancelled while getting ready', { request });
      this.releaseExtraLayers('cancelled');
      return;
    }
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const count = this.countInAt(
      now + START_LEAD_SECONDS,
      this.transport.startPoint(),
      this.transport.speed,
    );
    const delay = count ? count.beats * count.seconds : 0;
    this.gapFromSong = this.transport.startPoint();
    this.gapWasSilent = false;
    this.both((t) => {
      t.play(now + delay);
    });
    this.startPump();
    console.info('dewidebug play-along play', {
      from: this.position().toFixed(2),
      speed: this.transport.speed,
      loop: this.transport.loop,
      transpose: this.transpose,
      countIn: count,
      click: this.clickOn,
      perBeat: this.perBeat,
      drums: this.drums,
    });
    this.onEvent({ kind: 'state', playing: true });
  }

  pause(): void {
    this.halt();
    this.releaseExtraLayers('paused');
  }

  private halt(): void {
    this.startRequest += 1;
    this.startingNow = false;
    if (this.heldAt !== null) {
      console.info('dewidebug play-along pause while held', { at: this.heldAt });
      this.heldAt = null;
      this.onEvent({ kind: 'state', playing: false });
      return;
    }
    if (!this.ctx || !this.transport.playing) {
      this.endReplay();
      return;
    }
    const at = this.ctx.currentTime;
    this.deliverDue(at, 'pause');
    this.both((t) => {
      t.pause(at);
    });
    this.endReplay();
    this.stopPump();
    this.silence();
    stopAll(this.countInClicks, at);
    console.info('dewidebug play-along pause', { at: this.position().toFixed(2) });
    this.onEvent({ kind: 'state', playing: false });
  }

  seek(song: number): void {
    this.gapFromSong = song;
    this.moveTo(song);
  }

  private moveTo(song: number): void {
    this.deliverWrapsBeforeChange();
    const at = this.ctx?.currentTime ?? 0;
    this.both((t) => {
      t.seek(song, at);
    });
    if (this.transport.playing)
      console.info('dewidebug play-along seek', {
        to: song.toFixed(2),
        at: at.toFixed(3),
        movesAt: this.transport.resumesAt(at).toFixed(3),
      });
    if (this.transport.playing) this.silence();
    if (this.heldAt !== null) this.release();
  }

  setSpeed(speed: number): void {
    this.deliverWrapsBeforeChange();
    const at = this.ctx?.currentTime ?? 0;
    const changed = this.transport.setSpeed(speed, at);
    this.clicks.setSpeed(speed, at);
    if (this.replaying) this.takeTransport?.setSpeed(speed, at);
    if (changed && this.transport.playing)
      console.info('dewidebug play-along speed changed while playing', {
        speed,
        at: at.toFixed(3),
        movesAt: this.transport.resumesAt(at).toFixed(3),
      });
    if (changed && this.transport.playing) this.silence();
  }

  setPassListener(listener: (speed: number, loop: Loop) => void): void {
    this.passListener = listener;
  }

  setWrapPlanner(planner: WrapPlanner | null): void {
    this.wrapPlanner = planner;
    this.planned = null;
    const plan =
      planner !== null || this.replaying
        ? (wrapCtx: number, speed: number, loop: Loop) => this.planWrap(wrapCtx, speed, loop)
        : null;
    this.both((t) => {
      t.wrapPlan = plan;
    });
    console.info('dewidebug play-along wrap planner', { on: planner !== null });
  }

  private planWrap(wrapCtx: number, speed: number, loop: Loop): WrapDecision {
    const key = wrapCtx.toFixed(6);
    if (this.planned?.key === key) return this.planned.decision;
    const decision = this.replaying
      ? { speed, loop }
      : (this.wrapPlanner?.(wrapCtx, speed, loop) ?? this.transport.defaultWrapPlan(speed, loop));
    console.info('dewidebug wrap plan', {
      from: speed,
      to: decision.speed,
      loop: decision.loop,
    });
    this.planned = { key, decision };
    return decision;
  }

  setClick(on: boolean, perBeat: PerBeat, drums: boolean): void {
    if (on !== this.clickOn || perBeat !== this.perBeat || drums !== this.drums)
      console.info('dewidebug play-along click', { on, perBeat, drums });
    this.clickOn = on;
    this.perBeat = perBeat;
    this.drums = drums;
  }

  setClickGap(gap: GapClick): void {
    if (
      gap.enabled !== this.gap.enabled ||
      gap.play !== this.gap.play ||
      gap.mute !== this.gap.mute
    )
      console.info('dewidebug play-along click gap', { ...gap });
    this.gap = gap;
    this.gapWasSilent = false;
  }

  private clickAllowed(click: PerfClick): boolean {
    if (!this.gap.enabled) return true;
    const anchor = gapAnchorBar(this.perf, this.clicks.loop, this.gapFromSong);
    const silent = clickGapSilent(this.perf, click, this.gap, anchor);
    if (silent !== this.gapWasSilent) {
      this.gapWasSilent = silent;
      console.info(`dewidebug gap click ${silent ? 'silent' : 'sounding'} from bar`, {
        bar: barAt(this.perf, click.start + 1e-6) + 1,
        anchor: anchor + 1,
      });
    }
    return !silent;
  }

  setRamp(ramp: Ramp | null): void {
    this.transport.ramp = ramp;
    this.clicks.ramp = ramp;
  }

  setLoop(loop: Loop | null): void {
    this.deliverWrapsBeforeChange();
    const at = this.ctx?.currentTime ?? 0;
    const changed = this.transport.setLoop(loop, at);
    this.clicks.setLoop(loop, at);
    if (this.replaying) this.takeTransport?.setLoop(loop, at);
    if (!changed) {
      console.info('dewidebug play-along loop unchanged', { loop });
      return;
    }
    if (!this.transport.loop) this.gapFromSong = this.position();
    if (this.transport.playing) this.silence();
    if (this.heldAt !== null) this.release();
  }

  passAhead(): PassAhead | null {
    const ctx = this.ctx;
    if (!ctx || this.replaying) return null;
    return this.transport.passAhead(ctx.currentTime);
  }

  speedNow(): number {
    const ctx = this.ctx;
    return ctx ? this.transport.speedAt(ctx.currentTime) : this.transport.speed;
  }

  setTranspose(semitones: number): void {
    this.transpose = semitones;
    if (this.transport.playing) this.moveTo(this.position());
  }

  setNotes(notes: readonly PerfNote[]): void {
    if (!this.transport.setNotes(notes)) return;
    console.info('dewidebug play-along notes swapped', {
      notes: notes.length,
      playing: this.transport.playing,
    });
    if (this.transport.playing) this.moveTo(this.position());
  }

  setInclude(include: (note: PerfNote) => boolean): void {
    this.include = include;
    if (this.transport.playing) this.moveTo(this.position());
  }

  dispose(): void {
    this.endReplay();
    this.stopPump();
    this.silence();
    this.heldAt = null;
    this.sustained = false;
    this.wantedKeys.clear();
    this.silenceLive();
    stopAll(this.countInClicks, this.ctx?.currentTime ?? 0);
    this.extraLayers = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  private startPump(): void {
    this.stopPump();
    const tick = () => {
      const ctx = this.ctx;
      if (!ctx) return;
      const position = this.transport.songAt(ctx.currentTime);
      this.deliverDue(ctx.currentTime, 'pump');
      for (const s of this.transport.pump(ctx.currentTime, HORIZON_SECONDS, this.include)) {
        this.voice(s.note, s.when, s.duration);
      }
      if (this.clickOn) {
        const drums = this.drums;
        const speed = this.transport.speedAt(ctx.currentTime);
        const level = (c: PerfClick) => levelAt(this.perBeat, c, speed);
        for (const c of this.clicks.pump(
          ctx.currentTime,
          HORIZON_SECONDS,
          (c) => clickIsHeard(c, level(c), drums) && this.clickAllowed(c),
        )) {
          if (!this.master) continue;
          const now = level(c.note);
          if (now !== this.lastLevel) {
            console.info('dewidebug play-along hits per beat', {
              perBeat: this.perBeat,
              level: now,
              from: this.lastLevel,
              speed,
              beatSeconds: c.note.beatSeconds.toFixed(3),
            });
            this.lastLevel = now;
          }
          if (drums) {
            this.playHits(
              this.trackClicks,
              timeHits(hitsForClick(c.note, now), c.when, c.note, speed),
            );
          } else {
            keep(this.trackClicks, playClick(ctx, this.master, c.when, c.note.kind, BEAT_VOLUME));
          }
        }
      } else {
        this.clicks.pump(ctx.currentTime, HORIZON_SECONDS, () => false);
      }
      if (this.replaying && this.takeTransport) {
        const mine = this.takeTransport;
        for (const s of mine.pump(ctx.currentTime, HORIZON_SECONDS, () => true)) {
          this.takeVoice(s.note, s.when, s.duration);
        }
        mine.takePasses(ctx.currentTime);
        mine.takeWrapped(ctx.currentTime);
      }
      const limit = this.liveGate?.limit() ?? null;
      if (
        limit !== null &&
        !this.wrapPending &&
        this.transport.running(ctx.currentTime) &&
        position >= limit - HOLD_SLACK_SECONDS
      ) {
        this.hold(limit);
        return;
      }
      if (this.transport.finished(ctx.currentTime)) {
        const at = ctx.currentTime;
        this.both((t) => {
          t.pause(at);
        });
        const gate = this.liveGate;
        this.endReplay();
        this.stopPump();
        console.info('dewidebug play-along reached the end');
        this.onEvent({ kind: 'state', playing: false });
        this.onEvent({ kind: 'ended' });
        gate?.ended();
        this.releaseExtraLayers('ended');
      }
    };
    tick();
    this.timer = window.setInterval(tick, PUMP_MS);
  }

  deliverDueBeforeJudging(): void {
    const ctx = this.ctx;
    if (ctx) this.deliverDue(ctx.currentTime, 'press');
  }

  private deliverWrapsBeforeChange(): void {
    const ctx = this.ctx;
    if (ctx && this.transport.playing) this.deliverDue(ctx.currentTime, 'change', false);
  }

  private deliverDue(
    now: number,
    via: 'pump' | 'press' | 'pause' | 'change',
    withPasses = true,
  ): void {
    const position = this.transport.songAt(now);
    for (const { ended, next } of this.transport.takeWrapped(now)) {
      console.info('dewidebug play-along loop wrapped', {
        ended,
        next,
        to: position.toFixed(2),
        gate: this.liveGate !== null,
        replaying: this.replaying,
        via,
      });
      this.liveGate?.looped(ended, next);
      this.onEvent({ kind: 'loop', position, speed: this.transport.speedAt(now) });
    }
    if (!withPasses) return;
    for (const pass of this.transport.takePasses(now)) {
      console.info('dewidebug play-along whole loop pass', {
        ...pass,
        replaying: this.replaying,
        via,
      });
      if (!this.replaying) this.passListener(pass.speed, pass.loop);
    }
  }

  private hold(at: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.both((t) => {
      t.pause(now, at);
    });
    this.stopPump();
    this.heldAt = at;
    console.info('dewidebug play-along held at the next note', {
      at: at.toFixed(3),
      speed: this.transport.speed,
    });
    this.gate?.held(at);
  }

  private playHits(nodes: Set<AudioScheduledSourceNode>, hits: readonly TimedHit[]): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    for (const { hit, at } of hits)
      for (const node of playDrum(ctx, master, at, hit.voice, hit.level * BEAT_VOLUME))
        keep(nodes, node);
  }

  private stopPump(): void {
    window.clearInterval(this.timer);
    this.timer = undefined;
  }

  private silence(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const v of this.voices) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, 0.015);
      try {
        v.source.stop(now + 0.08);
      } catch (error) {
        console.info('dewidebug play-along voice already stopped', { error: String(error) });
      }
    }
    this.voices.clear();
    stopAll(this.trackClicks, now);
  }

  private voice(note: PerfNote, when: number, duration: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = Math.max(when, ctx.currentTime);
    this.sound(note.pitch + this.transpose, note.velocity, start, start + duration, this.voices);
  }

  private takeVoice(note: TakeNote, when: number, duration: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = Math.max(when, ctx.currentTime);
    this.sound(note.pitch, note.velocity, start, start + duration, this.voices);
  }

  private silenceLive(): void {
    const now = this.ctx?.currentTime ?? 0;
    for (const voice of this.liveVoices) voice.source.stop(now);
    this.pendingKeys.clear();
    this.liveKeys.clear();
    this.sustainedKeys.clear();
  }

  setLiveSound(on: boolean): void {
    if (this.liveSound === on) return;
    this.liveSound = on;
    if (!on) this.silenceLive();
    console.info('dewidebug live piano sound', { on });
  }

  setSustain(down: boolean): void {
    if (this.sustained === down) return;
    this.sustained = down;
    console.info('dewidebug live piano sustain', { down });
    if (down) return;
    for (const pitch of this.sustainedKeys) {
      if (!this.wantedKeys.has(pitch)) this.releaseKey(pitch);
    }
    this.sustainedKeys.clear();
  }

  keyDown(pitch: number, velocity: number): void {
    this.pendingKeys.delete(pitch);
    this.wantedKeys.add(pitch);
    if (!this.liveSound) return;
    const ctx = this.ctx;
    if (ctx?.state === 'running' && this.manifest) {
      this.startKey(pitch, velocity);
      return;
    }
    console.info('dewidebug play-along key waits for the piano to be ready', {
      pitch,
      state: ctx?.state ?? 'none',
    });
    const request = Symbol();
    this.pendingKeys.set(pitch, request);
    this.prepare().then(
      () => {
        if (this.pendingKeys.get(pitch) !== request) return;
        this.pendingKeys.delete(pitch);
        this.startKey(pitch, velocity);
        this.releaseExtraLayers('key');
      },
      (error: unknown) => {
        console.warn('dewidebug play-along key could not start audio', { error: String(error) });
      },
    );
  }

  keyUp(pitch: number): void {
    this.pendingKeys.delete(pitch);
    this.wantedKeys.delete(pitch);
    if (this.sustained) {
      this.sustainedKeys.add(pitch);
      return;
    }
    this.releaseKey(pitch);
  }

  private releaseKey(pitch: number): void {
    const voice = this.liveKeys.get(pitch);
    const ctx = this.ctx;
    if (!voice || !ctx) return;
    this.liveKeys.delete(pitch);
    const now = ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, RELEASE_TIME_CONSTANT);
    try {
      voice.source.stop(now + RELEASE_TIME_CONSTANT * 6);
    } catch (error) {
      console.info('dewidebug play-along key voice already stopped', { error: String(error) });
    }
  }

  private startKey(pitch: number, velocity: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.liveSound || !this.wantedKeys.has(pitch)) return;
    this.sustainedKeys.delete(pitch);
    this.releaseKey(pitch);
    const voice = this.sound(pitch, velocity, ctx.currentTime, null, this.liveVoices);
    if (voice) this.liveKeys.set(pitch, voice);
  }

  private sound(
    pitch: number,
    velocity: number,
    start: number,
    end: number | null,
    owner: Set<Voice>,
  ): Voice | null {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return null;
    const gain = ctx.createGain();
    const level = gainFor(velocity);
    gain.connect(master);
    let source: AudioScheduledSourceNode;
    const manifest = this.manifest;
    const choice = manifest ? chooseSample(manifest, pitch, velocity) : null;
    const usable =
      manifest && choice
        ? [choice.layer, ...manifest.layers.map((l) => l.name)]
            .map((layer) => buffers.get(sampleFile(manifest, choice.pitch, layer)))
            .find((b) => b !== undefined)
        : undefined;
    if (usable && choice) {
      const src = ctx.createBufferSource();
      src.buffer = usable;
      src.playbackRate.value = choice.rate;
      gain.gain.setValueAtTime(level, start);
      source = src;
    } else {
      if (!this.fallbackLogged) {
        this.fallbackLogged = true;
        console.info('dewidebug play-along playing with the fallback synth', { pitch });
      }
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level * 0.35, start + 0.005);
      gain.gain.setTargetAtTime(level * 0.12, start + 0.005, 0.4);
      source = osc;
    }
    source.connect(gain);
    source.start(start);
    let stopAt = Infinity;
    if (end !== null) {
      gain.gain.setTargetAtTime(0, end, RELEASE_TIME_CONSTANT);
      stopAt = end + RELEASE_TIME_CONSTANT * 6;
      source.stop(stopAt);
    }
    const voice: Voice = { source, gain, ends: stopAt };
    owner.add(voice);
    source.onended = () => {
      owner.delete(voice);
      gain.disconnect();
    };
    return voice;
  }
}
