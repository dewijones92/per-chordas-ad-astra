import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clampTrainer,
  MetronomeSettings as SettingsSchema,
  type MetronomeSave,
} from '@pcaa/shared';
import { api } from '../api/client.ts';
import { saves } from '../sync/saves.ts';
import type { CountInPlan, CountInPlayback } from './count-in.ts';
import { MetronomeEngine } from './engine.ts';
import { clampBpm, type MetronomeSettings, type Tick } from './scheduler.ts';
import { loadSettings, reconcile, saveSettings, type StampedSettings } from './settings-store.ts';
import { tapTempo } from './tap-tempo.ts';
import { units } from '../strings/en.ts';
import { shortcutOf } from '../ui/shortcuts.ts';
import { useStayAwake } from '../ui/stay-awake.ts';

export interface MetronomeApi {
  settings: MetronomeSettings;
  update: (patch: Partial<MetronomeSettings>) => void;
  setBpm: (bpm: number) => void;
  running: boolean;
  toggle: () => void;
  tap: () => void;
  tick: Tick | null;
  played: number;
  unlockAudio: () => void;
  chime: () => void;
  playCountIn: (plan: CountInPlan) => Promise<CountInPlayback>;
  setDrone: (hz: number | null) => Promise<void>;
  ladder: LadderState | null;
  startLadder: (owner: string, settings: MetronomeSettings) => void;
  dismissLadder: () => void;
  startError: string | null;
}

export interface LadderState {
  owner: string;
  startBpm: number;
  targetBpm: number;
  stoppedAt: number | null;
}

const MetronomeContext = createContext<MetronomeApi | null>(null);

const PUSH_DEBOUNCE_MS = 1500;

const reasonOf = (error: unknown): string =>
  error instanceof Error && error.message !== '' ? error.message : String(error);

type Origin = 'load' | 'user' | 'server';
interface Held extends StampedSettings {
  origin: Origin;
}

export function MetronomeProvider({ children }: { children: ReactNode }) {
  const engine = useRef<MetronomeEngine | null>(null);
  const taps = useRef<number[]>([]);
  const [held, setHeld] = useState<Held>(() => ({ ...loadSettings(), origin: 'load' }));
  const settings = held.settings;
  const latest = useRef<Held>(held);
  const unsent = useRef<MetronomeSave | null>(null);
  const pushTimer = useRef<number | undefined>(undefined);
  const [running, setRunning] = useState(false);
  useStayAwake('busy', running);
  const [tick, setTick] = useState<Tick | null>(null);
  const [played, setPlayed] = useState(0);
  const [ladder, setLadder] = useState<LadderState | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const ladderRef = useRef<LadderState | null>(null);
  const override = useRef<MetronomeSettings | null>(null);

  const getEngine = () => (engine.current ??= new MetronomeEngine());

  const push = useCallback((save: MetronomeSave, keepalive: boolean) => {
    const checked = SettingsSchema.safeParse(save.settings);
    if (!checked.success) {
      const why = checked.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      console.warn('dewidebug metronome settings out of range; kept in this browser only', {
        why,
        save,
      });
      saves.fail('metronome', units.settingsOutOfRange(why));
      return;
    }
    unsent.current = null;
    api.putMetronome(save, keepalive).then(
      (stored) => {
        const storedAt = stored ? Date.parse(stored.updatedAt) : -1;
        console.info('dewidebug metronome settings pushed', { at: save.at, storedAt });
        if (stored && storedAt > latest.current.at) {
          setHeld({ settings: stored.metronome, at: storedAt, origin: 'server' });
        }
      },
      (error: unknown) => {
        unsent.current ??= save;
        console.warn('dewidebug metronome settings push failed; kept locally', {
          error: String(error),
        });
      },
    );
  }, []);

  useEffect(() => {
    latest.current = held;
    saveSettings({ settings: held.settings, at: held.at });
    if (engine.current?.running) engine.current.retune(override.current ?? held.settings);
    if (held.origin !== 'user') return;
    unsent.current = { settings: held.settings, at: held.at };
    window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => {
      if (unsent.current) push(unsent.current, false);
    }, PUSH_DEBOUNCE_MS);
  }, [held, push]);

  useEffect(() => {
    let cancelled = false;
    api.getSettings().then(
      (remote) => {
        if (cancelled) return;
        const decision = reconcile(latest.current, remote, Date.now());
        console.info('dewidebug metronome settings reconciled with the data repo', {
          decision: decision.kind,
          localAt: latest.current.at,
          remoteAt: remote?.updatedAt ?? null,
          ...(decision.kind === 'none' ? { why: decision.why } : {}),
        });
        if (decision.kind === 'adopt') setHeld({ ...decision.stamped, origin: 'server' });
        if (decision.kind === 'push') push(decision.save, false);
      },
      (error: unknown) => {
        console.warn('dewidebug metronome settings fetch failed; using this browser’s copy', {
          error: String(error),
        });
      },
    );
    const onHide = () => {
      window.clearTimeout(pushTimer.current);
      if (unsent.current) push(unsent.current, true);
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onHide);
    };
  }, [push]);

  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let last: Tick | null = null;
    const loop = () => {
      const current = engine.current?.currentTick() ?? null;
      if (current && current !== last) {
        last = current;
        setTick(current);
        setPlayed(engine.current?.playedCount ?? 0);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [running]);

  useEffect(
    () => () => {
      engine.current?.stop();
    },
    [],
  );

  const update = useCallback((patch: Partial<MetronomeSettings>) => {
    setHeld((h) => ({
      settings: {
        ...h.settings,
        ...patch,
        bpm: clampBpm(patch.bpm ?? h.settings.bpm),
        trainer: clampTrainer(patch.trainer ?? h.settings.trainer),
      },
      at: Math.max(Date.now(), h.at + 1),
      origin: 'user',
    }));
  }, []);
  const setBpm = useCallback(
    (bpm: number) => {
      update({ bpm });
    },
    [update],
  );

  const holdLadder = useCallback((next: LadderState | null) => {
    ladderRef.current = next;
    setLadder(next);
  }, []);

  const toggle = useCallback(() => {
    const e = getEngine();
    if (e.running) {
      const active = ladderRef.current;
      if (override.current && active?.stoppedAt === null) {
        const reached = e.currentTick()?.bpm ?? active.startBpm;
        console.info('dewidebug ladder stopped', {
          owner: active.owner,
          startBpm: active.startBpm,
          targetBpm: active.targetBpm,
          reached,
        });
        holdLadder({ ...active, stoppedAt: reached });
      }
      override.current = null;
      e.stop();
      setRunning(false);
      setTick(null);
      return;
    }
    override.current = null;
    holdLadder(null);
    setStartError(null);
    e.start(settings).then(
      () => {
        setRunning(true);
      },
      (error: unknown) => {
        console.error('dewidebug metronome could not start audio', error);
        setStartError(reasonOf(error));
      },
    );
  }, [settings, holdLadder]);

  const startLadder = useCallback(
    (owner: string, ladderSettings: MetronomeSettings) => {
      const e = getEngine();
      if (e.running) e.stop();
      override.current = ladderSettings;
      holdLadder({
        owner,
        startBpm: ladderSettings.bpm,
        targetBpm: ladderSettings.trainer.maxBpm,
        stoppedAt: null,
      });
      setTick(null);
      setStartError(null);
      console.info('dewidebug ladder starting', {
        owner,
        startBpm: ladderSettings.bpm,
        targetBpm: ladderSettings.trainer.maxBpm,
        stepBpm: ladderSettings.trainer.stepBpm,
        everyBars: ladderSettings.trainer.everyBars,
        beatsPerBar: ladderSettings.beatsPerBar,
        savedBpm: latest.current.settings.bpm,
      });
      e.start(ladderSettings).then(
        () => {
          setRunning(true);
        },
        (error: unknown) => {
          console.error('dewidebug ladder could not start audio', error);
          setStartError(reasonOf(error));
          override.current = null;
          holdLadder(null);
          setRunning(false);
        },
      );
    },
    [holdLadder],
  );

  const dismissLadder = useCallback(() => {
    console.info('dewidebug ladder dismissed', { was: ladderRef.current });
    holdLadder(null);
  }, [holdLadder]);

  const tap = useCallback(() => {
    const result = tapTempo(taps.current, performance.now());
    taps.current = result.taps;
    if (result.bpm !== null) setBpm(result.bpm);
  }, [setBpm]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutOf(e) !== 'metronome') return;
      e.preventDefault();
      if (e.repeat) return;
      console.info('dewidebug metronome key', { key: e.key, wasRunning: running });
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [toggle, running]);

  const unlockAudio = useCallback(() => {
    getEngine()
      .unlock()
      .catch((error: unknown) => {
        console.error('dewidebug audio could not be unlocked', error);
      });
  }, []);

  const chime = useCallback(() => {
    getEngine()
      .chime()
      .catch((error: unknown) => {
        console.error('dewidebug chime could not play', error);
      });
  }, []);

  const playCountIn = useCallback((plan: CountInPlan) => getEngine().countIn(plan), []);

  const setDrone = useCallback((hz: number | null) => getEngine().setDrone(hz), []);

  const value = useMemo<MetronomeApi>(
    () => ({
      settings,
      update,
      setBpm,
      running,
      toggle,
      tap,
      tick,
      played,
      unlockAudio,
      chime,
      playCountIn,
      setDrone,
      ladder,
      startLadder,
      dismissLadder,
      startError,
    }),
    [
      settings,
      update,
      setBpm,
      running,
      toggle,
      tap,
      tick,
      played,
      unlockAudio,
      chime,
      playCountIn,
      setDrone,
      ladder,
      startLadder,
      dismissLadder,
      startError,
    ],
  );
  return <MetronomeContext value={value}>{children}</MetronomeContext>;
}

export function useSpaceForMetronome(): void {
  const { toggle, running } = useMetronome();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutOf(e) !== 'playPause') return;
      if (e.defaultPrevented) {
        console.info('dewidebug space left to the play-along', { key: e.key });
        return;
      }
      e.preventDefault();
      if (e.repeat) return;
      console.info('dewidebug metronome by space', { key: e.key, wasRunning: running });
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [toggle, running]);
}

export function useMetronome(): MetronomeApi {
  const api = useContext(MetronomeContext);
  if (!api) throw new Error('useMetronome must be used inside MetronomeProvider');
  return api;
}
