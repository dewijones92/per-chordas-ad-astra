import { useState } from 'react';

export function CountInput({
  value,
  min,
  max,
  label,
  testId,
  disabled = false,
  clampOn = 'change',
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  testId: string;
  disabled?: boolean;
  clampOn?: 'change' | 'blur';
  onChange: (value: number) => void;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const settleOnBlur = clampOn === 'blur';
  return (
    <input
      className="input mini"
      type="number"
      min={min}
      max={max}
      step={1}
      value={typing ?? value}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onChange={(e) => {
        const text = e.target.value;
        const typed = Math.round(Number(text));
        if (settleOnBlur) setTyping(text);
        if (text.trim() === '' || !Number.isFinite(typed)) {
          console.info('dewidebug count input ignored', { testId, text });
          return;
        }
        if (settleOnBlur) {
          const inRange = typed >= min && typed <= max;
          console.info('dewidebug count input typing', { testId, typed, applied: inRange });
          if (inRange) onChange(typed);
          return;
        }
        const applied = Math.min(max, Math.max(min, typed));
        console.info('dewidebug count input', { testId, typed, applied });
        onChange(applied);
      }}
      onBlur={() => {
        if (typing === null) return;
        const typed = Math.round(Number(typing));
        const settled = typing.trim() !== '' && Number.isFinite(typed);
        const applied = Math.min(max, Math.max(min, typed));
        console.info('dewidebug count input left', { testId, typing, settled, applied });
        if (settled && (typed < min || typed > max)) onChange(applied);
        setTyping(null);
      }}
    />
  );
}
