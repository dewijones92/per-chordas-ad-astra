import { speedPercent, speedPercentExact } from '@pcaa/shared';
import { useEffect, useRef, useState } from 'react';
import { units } from '../strings.ts';
import { PERCENT_INPUT_SETTLE_MS } from './percent-input-settle.ts';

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
  step: number | 'any';
  label: string;
  testId: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<{ text: string; base: number; pending: boolean } | null>(null);
  const stepSize = step === 'any' ? null : step;
  const live =
    draft !== null && (draft.pending || Math.abs(value - draft.base) <= (stepSize ?? 0) / 2 + 1e-9)
      ? draft
      : null;
  const text = live?.text ?? null;
  const display = (shown: number): string =>
    stepSize === null ? String(speedPercentExact(shown)) : String(speedPercent(shown));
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
    if (draft !== null && text === null) {
      console.info('dewidebug percent input kept a change made elsewhere', {
        testId,
        typed: draft.text,
        shown: value,
      });
    }
    setDraft(null);
    if (text === null) return;
    const typed = parse(text);
    if (typed === null) {
      console.info('dewidebug percent input ignored', { testId, text });
      return;
    }
    apply(typed);
  };
  const typing = (raw: string) => {
    cancelPending();
    const typed = parse(raw);
    const settles = typed !== null && inRange(typed);
    setDraft({ text: raw, base: value, pending: settles });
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
      setDraft(null);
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
        step={stepSize === null ? 'any' : stepSize * 100}
        value={text ?? display(value)}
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
            setDraft(null);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const current = (text === null ? null : parse(text)) ?? value;
            const places = (text ?? display(value)).split('.')[1]?.length ?? 0;
            const by = stepSize ?? 10 ** -(places + 2);
            cancelPending();
            setDraft(null);
            apply(current + (e.key === 'ArrowUp' ? by : -by));
          }
        }}
      />
      {units.percent}
    </span>
  );
}
