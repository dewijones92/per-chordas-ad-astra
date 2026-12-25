import type { PerBeat, Subdivision } from '@pcaa/shared';
import { strings, tips } from '../strings.ts';

const NOTE_VALUES = [
  { value: 1, label: '♩', named: 'quarter' },
  { value: 2, label: '♫', named: 'eighth' },
  { value: 3, label: '3', named: 'triplet' },
  { value: 4, label: '♬', named: 'sixteenth' },
  { value: 8, label: '32', named: 'thirtySecond' },
] as const satisfies readonly { value: Subdivision; label: string; named: string }[];

export function NoteValues({
  value,
  onChange,
  label,
  auto = false,
  testId,
}: {
  value: PerBeat;
  onChange: (value: PerBeat) => void;
  label: string;
  auto?: boolean;
  testId?: string;
}) {
  return (
    <div
      className="row tight"
      role="group"
      aria-label={label}
      data-testid={testId}
      data-value={value}
    >
      {auto && (
        <button
          type="button"
          className="btn small"
          title={tips.noteValues.auto}
          aria-pressed={value === 'auto'}
          onClick={() => {
            onChange('auto');
          }}
        >
          {strings.noteValues.auto}
        </button>
      )}
      {NOTE_VALUES.map((s) => (
        <button
          key={s.value}
          type="button"
          className="btn small icon"
          title={tips.metronome[s.named]}
          aria-label={tips.metronome[s.named]}
          aria-pressed={value === s.value}
          onClick={() => {
            onChange(s.value);
          }}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
