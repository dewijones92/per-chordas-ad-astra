type Pause = () => void;

let sounding: Pause | null = null;

export function recordingStarts(pause: Pause): void {
  if (sounding !== null && sounding !== pause) {
    console.info('dewidebug version recording paused: another one starts');
    sounding();
  }
  sounding = pause;
}

export function recordingGone(pause: Pause): void {
  if (sounding === pause) sounding = null;
}

export function pauseRecording(why: string): void {
  if (sounding === null) return;
  console.info('dewidebug version recording paused', { why });
  const pause = sounding;
  sounding = null;
  pause();
}
