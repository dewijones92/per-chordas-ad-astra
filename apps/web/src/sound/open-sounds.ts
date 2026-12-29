import type { SoundName } from '@pcaa/shared';

export interface PlayerFacts {
  sound: SoundName;
  pieceId: string;
  version: string;
  playing: boolean;
  position: number;
  speed: number;
  transpose: number;
  voices: number;
  nodes: number;
}

export interface PumpMeter {
  begin(): void;
  tick(everyMs: number): void;
  scheduled(secondsAhead: number): void;
}

export interface MeasuredPlayer {
  meter: PumpMeter | null;
  facts(): PlayerFacts;
  output(): AudioNode | null;
}

export interface OpenSound {
  sound: SoundName;
  number: number;
  ctx: AudioContext;
}

export interface PlayerWatcher {
  sounds(player: MeasuredPlayer): void;
  gone(player: MeasuredPlayer): void;
}

let opened: OpenSound[] = [];
let howMany = 0;
const players = new Set<MeasuredPlayer>();
const watchers = new Set<PlayerWatcher>();

export function openSounds(): readonly OpenSound[] {
  opened = opened.filter(({ ctx }) => ctx.state !== 'closed');
  return opened;
}

export function openSound(sound: SoundName, options?: AudioContextOptions): AudioContext {
  const ctx = new AudioContext(options);
  howMany += 1;
  opened = [...openSounds(), { sound, number: howMany, ctx }];
  return ctx;
}

export function playerSounds(player: MeasuredPlayer): void {
  if (players.has(player)) return;
  players.add(player);
  for (const watcher of watchers) watcher.sounds(player);
}

export function playerGone(player: MeasuredPlayer): void {
  if (!players.delete(player)) return;
  for (const watcher of watchers) watcher.gone(player);
}

export const soundingPlayers = (): ReadonlySet<MeasuredPlayer> => players;

export function watchPlayers(watcher: PlayerWatcher): () => void {
  watchers.add(watcher);
  for (const player of players) watcher.sounds(player);
  return () => {
    watchers.delete(watcher);
  };
}
