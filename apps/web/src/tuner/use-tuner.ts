import { useCallback, useEffect, useRef, useState } from 'react';
import { strings } from '../strings.ts';
import { median } from '../ui/numbers.ts';
import { said, type Said } from '../ui/said.ts';
import { isUsablePitch, openPitchStream } from './pitch-stream.ts';

const SMOOTHING = 5;
const SILENT_FRAMES_BEFORE_CLEAR = 30;

export interface TunerState {
  listening: boolean;
  hz: number | null;
  clarity: number;
  error: string | null;
  start: () => void;
  stop: () => void;
}

export function useTuner(): TunerState {
  const [listening, setListening] = useState(false);
  const [hz, setHz] = useState<number | null>(null);
  const [clarity, setClarity] = useState(0);
  const [error, setError] = useState<Said | null>(null);
  const close = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  const stop = useCallback(() => {
    generation.current += 1;
    close.current?.();
    close.current = null;
    setListening(false);
    setHz(null);
  }, []);

  const start = useCallback(() => {
    if (close.current) {
      console.info('dewidebug tuner start ignored: already starting or running');
      return;
    }
    const mine = ++generation.current;
    setError(null);
    const recent: number[] = [];
    let silentFrames = 0;
    close.current = openPitchStream('tuner', {
      onFrame: (pitch, quality) => {
        if (isUsablePitch(pitch, quality)) {
          recent.push(pitch);
          if (recent.length > SMOOTHING) recent.shift();
          setHz(median(recent));
          setClarity(quality);
          silentFrames = 0;
        } else if (++silentFrames > SILENT_FRAMES_BEFORE_CLEAR) {
          recent.length = 0;
          setHz(null);
          setClarity(quality);
        }
      },
      onState: (state) => {
        if (mine !== generation.current) return;
        if (state.state === 'listening') {
          setListening(true);
          return;
        }
        close.current = null;
        setError(said(() => strings.tuner.micUnavailable(state.message)));
      },
    });
  }, []);

  useEffect(() => stop, [stop]);

  return { listening, hz, clarity, error: error?.text ?? null, start, stop };
}
