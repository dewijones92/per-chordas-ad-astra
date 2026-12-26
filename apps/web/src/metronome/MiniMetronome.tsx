import { strings, tips } from '../strings.ts';
import { useMetronome } from './MetronomeProvider.tsx';

export function MiniMetronome() {
  const m = useMetronome();
  if (!m.running) return null;
  return (
    <button
      type="button"
      className="btn small coral mini-metro"
      onClick={m.toggle}
      title={tips.nav.stopMetronome}
    >
      <span className={`mini-beat${m.tick?.beat === 0 ? ' accent' : ''}`} key={m.played} />
      {strings.nav.metronomeRunning(m.tick?.bpm ?? m.settings.bpm)}
    </button>
  );
}
