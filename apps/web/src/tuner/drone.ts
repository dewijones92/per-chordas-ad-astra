export const DRONE_RAMP_SECONDS = 0.08;
export const DRONE_LEVEL = 0.18;
const STOP_AFTER_FADE_SECONDS = 0.02;

export interface DroneVoice {
  hz: number;
  release: (now: number) => number;
}

export function startDrone(
  ctx: BaseAudioContext,
  destination: AudioNode,
  hz: number,
  at: number,
  volume = 1,
): DroneVoice {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(DRONE_LEVEL * volume, at + DRONE_RAMP_SECONDS);
  osc.connect(gain);
  gain.connect(destination);
  osc.addEventListener('ended', () => {
    gain.disconnect();
  });
  osc.start(at);
  return {
    hz,
    release: (now) => {
      const silentAt = now + DRONE_RAMP_SECONDS;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, silentAt);
      osc.stop(silentAt + STOP_AFTER_FADE_SECONDS);
      return silentAt;
    },
  };
}
