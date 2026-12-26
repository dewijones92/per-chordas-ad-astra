import { useEffect, useState } from 'react';
import { A4_MAX, A4_MIN, droneHz, hzToNote, nearestString, noteLabel, TUNINGS } from './notes.ts';
import { useTuner } from './use-tuner.ts';
import './tuner.css';
import { useMetronome } from '../metronome/MetronomeProvider.tsx';
import { strings, tips } from '../strings.ts';
import { useStayAwake } from '../ui/stay-awake.ts';

const IN_TUNE_CENTS = 5;

function Needle({ cents }: { cents: number | null }) {
  const clamped = cents === null ? 0 : Math.max(-50, Math.min(50, cents));
  const angle = (clamped / 50) * 60;
  const inTune = cents !== null && Math.abs(cents) <= IN_TUNE_CENTS;
  return (
    <svg viewBox="0 0 200 120" className="needle" aria-hidden="true">
      <path
        d="M20 110 A80 80 0 0 1 180 110"
        fill="none"
        stroke="var(--line)"
        strokeWidth="14"
        strokeLinecap="round"
      />
      <path d="M93 32 A80 80 0 0 1 107 32" fill="none" stroke="var(--teal)" strokeWidth="14" />
      {[-50, -25, 0, 25, 50].map((c) => {
        const a = ((c / 50) * 60 - 90) * (Math.PI / 180);
        return (
          <line
            key={c}
            x1={100 + 66 * Math.cos(a)}
            y1={110 + 66 * Math.sin(a)}
            x2={100 + 58 * Math.cos(a)}
            y2={110 + 58 * Math.sin(a)}
            stroke="var(--ink-soft)"
            strokeWidth="2"
          />
        );
      })}
      <g
        transform={`rotate(${String(angle)} 100 110)`}
        style={{ transition: 'transform 80ms linear' }}
      >
        <line
          x1="100"
          y1="110"
          x2="100"
          y2="34"
          stroke={inTune ? 'var(--ok)' : cents === null ? 'var(--line)' : 'var(--coral)'}
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
      <circle cx="100" cy="110" r="9" fill="var(--ink)" />
    </svg>
  );
}

export function TunerPanel() {
  const tuner = useTuner();
  const [tuningId, setTuningId] = useState('standard');
  const [a4, setA4] = useState(440);
  const tuning = TUNINGS.find((t) => t.id === tuningId) ?? TUNINGS[0];
  const reading = tuner.hz === null ? null : hzToNote(tuner.hz, a4);
  const string = tuner.hz === null || !tuning ? null : nearestString(tuner.hz, tuning, a4);
  const inTune = reading !== null && Math.abs(reading.cents) <= IN_TUNE_CENTS;
  const { setDrone } = useMetronome();
  const [droneIndex, setDroneIndex] = useState<number | null>(null);
  const [droneError, setDroneError] = useState<string | null>(null);
  const hz = tuning && droneIndex !== null ? droneHz(tuning, droneIndex, a4) : null;
  useStayAwake('open', tuner.listening || hz !== null);

  useEffect(() => {
    if (hz === null) return;
    console.info('dewidebug tuner drone holding', { hz });
    setDrone(hz).catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      console.error('dewidebug tuner drone could not start; button let go', { hz, why });
      setDroneError(why);
      setDroneIndex(null);
    });
    return () => {
      console.info('dewidebug tuner drone letting go', { hz });
      setDrone(null).catch((error: unknown) => {
        console.error('dewidebug tuner drone could not stop', { hz, error: String(error) });
      });
    };
  }, [hz, setDrone]);

  const startListening = () => {
    if (droneIndex !== null) {
      console.info('dewidebug tuner starts listening, so the drone is let go first', {
        droneIndex,
      });
      setDroneIndex(null);
    }
    tuner.start();
  };

  const holdString = (index: number, pressed: boolean) => {
    setDroneError(null);
    if (pressed) {
      console.info('dewidebug tuner drone tapped off', { index });
      setDroneIndex(null);
      return;
    }
    const wanted = tuning ? droneHz(tuning, index, a4) : null;
    if (wanted === null) {
      console.info('dewidebug tuner drone not started: no pitch for this string', {
        index,
        a4,
        tuning: tuningId,
      });
      return;
    }
    if (tuner.listening) {
      console.info('dewidebug tuner stops listening so the drone is not heard as a note', {
        index,
      });
      tuner.stop();
    }
    setDroneIndex(index);
  };

  return (
    <section className="tuner" aria-label={tips.tuner.panel}>
      <div className="row">
        <button
          type="button"
          className={`btn ${tuner.listening ? 'coral' : 'teal'}`}
          onClick={tuner.listening ? tuner.stop : startListening}
          data-testid="tuner-toggle"
        >
          {tuner.listening ? strings.tuner.stop : strings.tuner.start}
        </button>
        <div className="spacer" />
        <label className="row small-field">
          <span className="muted">A4</span>
          <input
            className="input mini"
            type="number"
            min={A4_MIN}
            max={A4_MAX}
            data-testid="tuner-a4"
            value={a4}
            onChange={(e) => {
              setA4(Number(e.target.value) || 440);
            }}
          />
        </label>
      </div>
      {tuner.error && <p className="error">{tuner.error}</p>}
      {droneError && (
        <p className="error" role="alert" data-testid="tuner-drone-error">
          {strings.tuner.droneFailed(droneError)}
        </p>
      )}
      <div
        className={`tuner-readout${inTune ? ' in-tune' : ''}`}
        data-testid="tuner-readout"
        data-note={reading ? `${reading.name}${String(reading.octave)}` : ''}
        data-cents={reading?.cents ?? ''}
        data-hz={tuner.hz?.toFixed(3) ?? ''}
      >
        <Needle cents={reading?.cents ?? null} />
        <div className="note">
          {reading ? (
            <>
              <span className="note-name">{reading.name}</span>
              <span className="note-octave">{reading.octave}</span>
            </>
          ) : (
            <span className="note-name muted">{tuner.listening ? '…' : '–'}</span>
          )}
        </div>
        <div className="cents">
          {reading
            ? strings.tuner.reading(reading.cents, tuner.hz?.toFixed(1) ?? '')
            : tuner.listening
              ? strings.tuner.playString
              : strings.tuner.notListening}
        </div>
      </div>
      <label className="field">
        {strings.tuner.tuning}
        <select
          className="input"
          value={tuningId}
          onChange={(e) => {
            console.info('dewidebug tuner tuning changed, drone let go', { to: e.target.value });
            setTuningId(e.target.value);
            setDroneIndex(null);
          }}
        >
          {TUNINGS.map((t) => (
            <option key={t.id} value={t.id}>
              {strings.tuner.tunings[t.id]}
            </option>
          ))}
        </select>
      </label>
      <div className="strings" aria-label={tips.tuner.strings}>
        {tuning?.strings.map((midi, i) => {
          const pressed = hz !== null && droneIndex === i;
          return (
            <button
              type="button"
              key={midi * 10 + i}
              className={`string${string?.index === i ? (Math.abs(string.cents) <= IN_TUNE_CENTS ? ' hit ok' : ' hit') : ''}`}
              aria-pressed={pressed}
              title={tips.tuner.drone(noteLabel(midi))}
              data-testid="tuner-string"
              data-note={noteLabel(midi)}
              onClick={() => {
                holdString(i, pressed);
              }}
            >
              {noteLabel(midi)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
