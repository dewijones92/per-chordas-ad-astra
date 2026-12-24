import {
  GAP_MAX_BARS,
  GAP_MIN_BARS,
  GROOVES,
  METRONOME_SOUNDS,
  TRAINER_EVERY_MAX,
  TRAINER_EVERY_MIN,
  TRAINER_STEP_MAX,
  TRAINER_STEP_MIN,
  type GapClick,
  type Groove,
  type SpeedTrainer,
} from '@pcaa/shared';
import { MAX_BPM, MIN_BPM, silentBarOf } from './scheduler.ts';
import { useMetronome } from './MetronomeProvider.tsx';
import { StartError } from './StartError.tsx';
import './metronome.css';
import { pickGroove } from '../drums/grooves.ts';
import { strings, tips, units } from '../strings.ts';
import { Choice } from '../ui/Choice.tsx';
import { CountInput } from '../ui/CountInput.tsx';
import { DistractionFreeNotice } from '../ui/DistractionFree.tsx';
import { NoteValues } from '../ui/NoteValues.tsx';

export function MetronomePanel({ compact = false }: { compact?: boolean }) {
  const m = useMetronome();
  const { settings } = m;
  const beats = Array.from({ length: settings.beatsPerBar }, (_, i) => i);
  const activeBeat = m.running && m.tick ? m.tick.beat : -1;
  const liveBpm = m.running && m.tick ? m.tick.bpm : settings.bpm;
  const { gap } = settings;
  const silentBar = gap.enabled && m.running && m.tick ? silentBarOf(m.tick, gap) : null;
  const setGap = (next: GapClick) => {
    console.info('dewidebug metronome gap', {
      play: next.play,
      mute: next.mute,
      enabled: next.enabled,
    });
    m.update({ gap: next });
  };
  const setTrainer = (next: SpeedTrainer) => {
    console.info('dewidebug metronome trainer', next);
    m.update({ trainer: next });
  };

  return (
    <section className={`metronome${compact ? ' compact' : ''}`} aria-label={tips.metronome.panel}>
      <div className="metro-top">
        <button
          type="button"
          className="btn icon small"
          aria-label={tips.metronome.slower}
          onClick={() => {
            m.setBpm(settings.bpm - 1);
          }}
        >
          −
        </button>
        <div className="bpm" data-testid="metronome-bpm">
          <span className="bpm-number">{liveBpm}</span>
          <span className="bpm-unit">{units.bpm}</span>
        </div>
        <button
          type="button"
          className="btn icon small"
          aria-label={tips.metronome.faster}
          onClick={() => {
            m.setBpm(settings.bpm + 1);
          }}
        >
          +
        </button>
        <div className="spacer" />
        <button
          type="button"
          className={`btn ${m.running ? 'coral' : 'primary'} play`}
          onClick={m.toggle}
          aria-pressed={m.running}
          data-testid="metronome-toggle"
        >
          {m.running ? strings.metronome.stop : strings.metronome.start}
        </button>
      </div>
      <StartError why={m.startError} testId="metronome-start-error" />
      {m.startError !== null && (
        <DistractionFreeNotice testId="distraction-free-metronome-error">
          <span className="error">{strings.metronome.startFailed(m.startError)}</span>
        </DistractionFreeNotice>
      )}

      <input
        type="range"
        min={MIN_BPM}
        max={300}
        value={settings.bpm}
        aria-label={tips.metronome.tempo}
        onChange={(e) => {
          m.setBpm(Number(e.target.value));
        }}
        className="tempo-slider"
      />

      <div className="beats" data-testid="metronome-beats" data-played={m.played}>
        {beats.map((b) => (
          <span
            key={b}
            className={`beat${b === 0 && settings.accentFirstBeat ? ' accent' : ''}${b === activeBeat ? ' on' : ''}`}
          />
        ))}
      </div>

      <div className="row">
        <Choice
          label={strings.metronome.sound}
          title={tips.metronome.sound}
          value={settings.sound}
          options={METRONOME_SOUNDS.map((sound) => ({
            value: sound,
            label: strings.metronome.sounds[sound],
            tip: tips.metronome.sounds[sound],
          }))}
          testId="metronome-sound"
          onChange={(sound) => {
            m.update({ sound });
          }}
        />
        {settings.sound === 'drums' && (
          <label className="row small-field groove-field" title={tips.metronome.groove}>
            <span className="muted">{strings.metronome.groove}</span>
            <select
              className="input groove-select"
              value={settings.groove}
              data-testid="metronome-groove"
              onChange={(e) => {
                const groove = e.target.value as Groove;
                const patch = pickGroove(groove);
                console.info('dewidebug metronome groove picked', {
                  groove,
                  beatsPerBar: { from: settings.beatsPerBar, to: patch.beatsPerBar },
                });
                m.update(patch);
              }}
            >
              {GROOVES.map((g) => (
                <option key={g} value={g} title={tips.metronome.grooves[g]}>
                  {strings.metronome.grooves[g]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="row">
        <button type="button" className="btn small sun" onClick={m.tap} title={tips.metronome.tap}>
          {strings.metronome.tap}
        </button>
        <label className="row small-field">
          <span className="muted">{strings.metronome.beats}</span>
          <select
            className="input mini"
            value={settings.beatsPerBar}
            onChange={(e) => {
              m.update({ beatsPerBar: Number(e.target.value) });
            }}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <NoteValues
          value={settings.subdivision}
          label={tips.metronome.subdivision}
          onChange={(subdivision) => {
            if (subdivision !== 'auto') m.update({ subdivision });
          }}
        />
        <label className="row small-field">
          <input
            type="checkbox"
            checked={settings.accentFirstBeat}
            onChange={(e) => {
              m.update({ accentFirstBeat: e.target.checked });
            }}
          />
          <span>{strings.metronome.accent}</span>
        </label>
        {compact && (
          <label className="row small-field" title={tips.metronome.gap}>
            <input
              type="checkbox"
              checked={gap.enabled}
              data-testid="metronome-gap-enabled"
              onChange={(e) => {
                setGap({ ...gap, enabled: e.target.checked });
              }}
            />
            <span>{strings.metronome.gap}</span>
          </label>
        )}
      </div>

      {!compact && (
        <details className="trainer" open={settings.trainer.enabled}>
          <summary>
            <label
              className="row small-field"
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              <input
                type="checkbox"
                checked={settings.trainer.enabled}
                onChange={(e) => {
                  m.update({ trainer: { ...settings.trainer, enabled: e.target.checked } });
                }}
              />
              <span>{strings.metronome.trainer}</span>
            </label>
          </summary>
          <div className="row trainer-fields">
            <label className="field">
              {units.plusBpm}
              <CountInput
                value={settings.trainer.stepBpm}
                min={TRAINER_STEP_MIN}
                max={TRAINER_STEP_MAX}
                label={tips.metronome.trainerStep}
                testId="metronome-trainer-step"
                onChange={(stepBpm) => {
                  setTrainer({ ...settings.trainer, stepBpm });
                }}
              />
            </label>
            <label className="field">
              {units.everyBars}
              <CountInput
                value={settings.trainer.everyBars}
                min={TRAINER_EVERY_MIN}
                max={TRAINER_EVERY_MAX}
                label={tips.metronome.trainerEvery}
                testId="metronome-trainer-every"
                onChange={(everyBars) => {
                  setTrainer({ ...settings.trainer, everyBars });
                }}
              />
            </label>
            <label className="field">
              {units.upTo}
              <CountInput
                value={settings.trainer.maxBpm}
                min={MIN_BPM}
                max={MAX_BPM}
                clampOn="blur"
                label={tips.metronome.trainerUpTo}
                testId="metronome-trainer-max"
                onChange={(maxBpm) => {
                  setTrainer({ ...settings.trainer, maxBpm });
                }}
              />
            </label>
          </div>
        </details>
      )}

      {!compact && (
        <details className="metronome-gap" open={gap.enabled}>
          <summary>
            <label
              className="row small-field"
              title={tips.metronome.gap}
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              <input
                type="checkbox"
                checked={gap.enabled}
                data-testid="metronome-gap-enabled"
                onChange={(e) => {
                  setGap({ ...gap, enabled: e.target.checked });
                }}
              />
              <span>{strings.metronome.gap}</span>
            </label>
          </summary>
          <div className="row metronome-gap-fields">
            <label className="row small-field">
              <span className="muted">{strings.metronome.gapOn}</span>
              <CountInput
                value={gap.play}
                min={GAP_MIN_BARS}
                max={GAP_MAX_BARS}
                label={tips.metronome.gapPlay}
                testId="metronome-gap-play"
                onChange={(play) => {
                  setGap({ ...gap, play });
                }}
              />
              <span className="muted">{units.barsOn}</span>
            </label>
            <label className="row small-field">
              <span className="muted">{strings.metronome.gapOff}</span>
              <CountInput
                value={gap.mute}
                min={GAP_MIN_BARS}
                max={GAP_MAX_BARS}
                label={tips.metronome.gapMute}
                testId="metronome-gap-mute"
                onChange={(mute) => {
                  setGap({ ...gap, mute });
                }}
              />
              <span className="muted">{units.barsOff}</span>
            </label>
          </div>
          {gap.enabled && m.running && (
            <div
              className={`metronome-gap-now${silentBar ? ' metronome-gap-silent' : ''}`}
              data-testid="metronome-gap-now"
              role="status"
            >
              {silentBar ? strings.metronome.gapNow(silentBar.bar, silentBar.of) : ''}
            </div>
          )}
        </details>
      )}
    </section>
  );
}
