import { speedPercent } from '@pcaa/shared';
import { useEffect, useRef, useState } from 'react';
import { units } from '../strings.ts';

export const PERCENT_INPUT_SETTLE_MS = 700;

export function PercentInput({
  value,
  min,
  max,
  step,
  label,
  testId,
  disabled = false,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  testId: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (pending.current !== null) clearTimeout(pending.current);
    },
    [],
  );
  const cancelPending = () => {
    if (pending.current === null) return;
    clearTimeout(pending.current);
    pending.current = null;
  };
  const parse = (raw: string): number | null => {
    const typed = Number(raw);
    return raw.trim() === '' || !Number.isFinite(typed) ? null : typed / 100;
  };
  const inRange = (next: number) => next >= min - 1e-9 && next <= max + 1e-9;
  const apply = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    console.info('dewidebug percent input', { testId, typed: next, applied: clamped });
    onChange(clamped);
  };
  const commit = () => {
    cancelPending();
    if (text === null) return;
    setText(null);
    const typed = parse(text);
    if (typed === null) {
      console.info('dewidebug percent input ignored', { testId, text });
      return;
    }
    apply(typed);
  };
  const typing = (raw: string) => {
    setText(raw);
    cancelPending();
    const typed = parse(raw);
    const settles = typed !== null && inRange(typed);
    console.info('dewidebug percent input typing', {
      testId,
      text: raw,
      typed,
      appliesAfterMs: settles ? PERCENT_INPUT_SETTLE_MS : null,
    });
    if (typed === null || !settles) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      console.info('dewidebug percent input settled while typing', { testId, applied: typed });
      onChange(typed);
    }, PERCENT_INPUT_SETTLE_MS);
  };
  return (
    <span className="percent-input">
      <input
        className="input mini"
        type="number"
        min={min * 100}
        max={max * 100}
        step={step * 100}
        value={text ?? String(speedPercent(value))}
        aria-label={label}
        data-testid={testId}
        disabled={disabled}
        onChange={(e) => {
          typing(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === ' ') {
            console.info('dewidebug percent input gives Space to play', { testId, text });
            commit();
            return;
          }
          e.stopPropagation();
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            e.preventDefault();
            cancelPending();
            setText(null);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const shown = (text === null ? null : parse(text)) ?? value;
            cancelPending();
            setText(null);
            apply(shown + (e.key === 'ArrowUp' ? step : -step));
          }
        }}
      />
      {units.percent}
    </span>
  );
}
