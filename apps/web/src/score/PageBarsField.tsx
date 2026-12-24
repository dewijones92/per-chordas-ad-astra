import { PAGE_BARS_MAX } from '@pcaa/shared';
import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { strings, tips, units } from '../strings.ts';

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'invalid' }
  | { kind: 'failed'; why: string };

interface Draft {
  text: string;
  bad: boolean;
}

const IDLE: Status = { kind: 'idle' };
const WHOLE_NUMBER = /^\d+$/;

function statusText(status: Status): string | null {
  switch (status.kind) {
    case 'idle':
      return null;
    case 'saving':
      return strings.turnBars.saving;
    case 'saved':
      return strings.turnBars.saved;
    case 'invalid':
      return strings.turnBars.invalid;
    case 'failed':
      return strings.turnBars.failed(status.why);
  }
}

export function PageBarsField({
  page,
  bars,
  onSave,
}: {
  page: number;
  bars: number | null;
  onSave: (bars: number | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<Status>(IDLE);
  const shown = draft === null ? (bars === null ? '' : String(bars)) : draft.text;

  const save = (value: number | null) => {
    console.info('dewidebug page bars saving', { page, bars: value });
    setStatus({ kind: 'saving' });
    onSave(value).then(
      () => {
        console.info('dewidebug page bars saved', { page, bars: value });
        setStatus({ kind: 'saved' });
      },
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        console.warn('dewidebug page bars save failed', { page, bars: value, why });
        setStatus({ kind: 'failed', why });
      },
    );
  };

  const commit = () => {
    if (draft === null) return;
    const text = draft.text.trim();
    setDraft(null);
    if (!draft.bad && text === '') {
      if (bars === null) {
        console.info('dewidebug page bars not saved: empty and it had none', { page });
        return;
      }
      save(null);
      return;
    }
    const value = WHOLE_NUMBER.test(text) ? Number(text) : Number.NaN;
    if (draft.bad || !Number.isInteger(value) || value < 1 || value > PAGE_BARS_MAX) {
      console.info('dewidebug page bars not saved: not a number of bars', { page, text });
      setStatus({ kind: 'invalid' });
      return;
    }
    if (value === bars) {
      console.info('dewidebug page bars not saved: unchanged', { page, bars });
      return;
    }
    save(value);
  };

  const text = statusText(status);
  return (
    <span
      className="page-bars distraction-free-part"
      data-testid={`page-bars-${String(page)}`}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={PAGE_BARS_MAX}
        step={1}
        value={shown}
        aria-label={tips.turnBars.pageBars(page)}
        title={tips.turnBars.pageBars(page)}
        data-testid={`page-bars-input-${String(page)}`}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setDraft({ text: e.target.value, bad: e.target.validity.badInput });
        }}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') commit();
        }}
      />
      <span className="page-bars-unit">{units.turnBars.bars}</span>
      {text !== null && (
        <span
          className={status.kind === 'failed' || status.kind === 'invalid' ? 'error' : 'muted'}
          role="status"
          data-testid={`page-bars-status-${String(page)}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
