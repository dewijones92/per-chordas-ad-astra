import { AUDIO_ACCEPT, MUSIC_ACCEPT, SCORE_ACCEPT } from '@pcaa/shared';
import { useHandheld } from './layout.ts';

export type Picked = 'score' | 'audio' | 'music' | 'library';

const ACCEPTS: Readonly<Record<Picked, string>> = {
  score: SCORE_ACCEPT,
  audio: AUDIO_ACCEPT,
  music: MUSIC_ACCEPT,
  library: '.zip,application/zip',
};

export function acceptFor(picked: Picked, handheld: boolean): string | undefined {
  return handheld && picked === 'music' ? undefined : ACCEPTS[picked];
}

export function useAccept(picked: Picked): string | undefined {
  return acceptFor(picked, useHandheld());
}
