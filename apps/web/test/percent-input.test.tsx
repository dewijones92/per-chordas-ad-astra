import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PercentInput } from '../src/ui/PercentInput.tsx';
import { PERCENT_INPUT_SETTLE_MS } from '../src/ui/percent-input-settle.ts';

function Harness({
  onChange,
  start,
  min = 0.005,
  max = 0.2,
  outside = start,
  step = 0.005,
}: {
  onChange: (value: number) => void;
  start: number;
  min?: number;
  max?: number;
  outside?: number;
  step?: number | 'any';
}) {
  const [value, setValue] = useState(start);
  return (
    <>
      <PercentInput
        value={value}
        min={min}
        max={max}
        step={step}
        label="box"
        testId="box"
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button
        type="button"
        data-testid="outside"
        onClick={() => {
          setValue(outside);
        }}
      />
    </>
  );
}

const input = () => screen.getByTestId<HTMLInputElement>('box');
const type = (text: string) => {
  fireEvent.change(input(), { target: { value: text } });
};
const pause = (ms = PERCENT_INPUT_SETTLE_MS) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe('PercentInput', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('applies a number in range once typing pauses, without Enter or leaving the box', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('0.5');
    pause(PERCENT_INPUT_SETTLE_MS - 1);
    expect(onChange).not.toHaveBeenCalled();
    pause(1);

    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.005);
    expect(input().value).toBe('0.5');
  });

  it('never applies the first digit of a number typed without a pause, so typing 50 never plays at 5%', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={1} min={0.05} max={2} />);

    type('5');
    pause(PERCENT_INPUT_SETTLE_MS / 2);
    type('50');
    pause();

    expect(onChange.mock.calls).toEqual([[0.5]]);
  });

  it('does not apply a partial number below the range while it is being typed', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('0');
    pause();
    expect(input().value).toBe('0');
    expect(onChange).not.toHaveBeenCalled();
    type('0.5');
    pause();

    expect(onChange.mock.calls).toEqual([[0.005]]);
  });

  it('applies at once on Enter, pulling a number out of range into it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('0');
    fireEvent.keyDown(input(), { key: 'Enter' });
    pause();

    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.005);
    expect(input().value).toBe('0.5');
  });

  it('applies at once when the box is left, pulling a number out of range into it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('50');
    fireEvent.blur(input());
    pause();

    expect(onChange).toHaveBeenCalledExactlyOnceWith(0.2);
    expect(input().value).toBe('20');
  });

  it('goes back to the kept value when the box is left empty', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('');
    fireEvent.blur(input());
    pause();

    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('1');
  });

  it('drops a typed number on Escape before it has applied', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.01} />);

    type('3');
    fireEvent.keyDown(input(), { key: 'Escape' });
    pause();

    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('1');
  });

  it('shows a change made elsewhere, such as the loop speeding up, after a typed number has applied', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.8} min={0.05} max={2} outside={0.905} />);

    type('90');
    pause();
    expect(input().value).toBe('90');
    fireEvent.click(screen.getByTestId('outside'));

    expect(input().value).toBe('90.5');
    fireEvent.blur(input());
    pause();
    expect(onChange.mock.calls).toEqual([[0.9]]);
    expect(input().value).toBe('90.5');
  });

  it('does not resurrect a settled typed number when the speed moves away and back near it', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Harness onChange={onChange} start={0.8} min={0.05} max={2} outside={0.905} />,
    );

    type('90');
    pause();
    fireEvent.click(screen.getByTestId('outside'));
    expect(input().value).toBe('90.5');
    rerender(<Harness onChange={onChange} start={0.8} min={0.05} max={2} outside={0.901} />);
    fireEvent.click(screen.getByTestId('outside'));

    expect(input().value).toBe('90.1');
  });

  it('keeps a number still being typed when the speed changes elsewhere, then applies it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.8} min={0.05} max={2} outside={0.805} />);

    type('90');
    fireEvent.click(screen.getByTestId('outside'));
    expect(input().value).toBe('90');
    pause();

    expect(onChange.mock.calls).toEqual([[0.9]]);
    expect(input().value).toBe('90');
  });

  it('takes any typed step when the step is any, and shows it as typed', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.005} min={0.00001} step="any" />);

    type('0.25');
    pause();

    expect(onChange.mock.calls).toEqual([[0.0025]]);
    expect(input().value).toBe('0.25');

    type('0.05');
    pause();

    expect(onChange.mock.calls).toEqual([[0.0025], [0.0005]]);
    expect(input().value).toBe('0.05');
  });

  it('steps from the number on screen with the arrow keys', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} start={0.05} />);

    type('1');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    pause();

    expect(onChange.mock.calls).toEqual([[0.005]]);
    expect(input().value).toBe('0.5');
  });
});
