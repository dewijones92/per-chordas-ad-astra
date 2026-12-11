import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountInput } from '../src/ui/CountInput.tsx';

function Harness({
  onChange,
  clampOn,
  min,
  max,
  start,
}: {
  onChange: (value: number) => void;
  clampOn?: 'change' | 'blur';
  min: number;
  max: number;
  start: number;
}) {
  const [value, setValue] = useState(start);
  return (
    <CountInput
      value={value}
      min={min}
      max={max}
      label="count"
      testId="count"
      {...(clampOn ? { clampOn } : {})}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const input = () => screen.getByTestId('count') as HTMLInputElement;
const type = (text: string) => {
  fireEvent.change(input(), { target: { value: text } });
};

describe('CountInput', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('by default, a small range', () => {
    it('applies each typed number at once, pulled into the range', () => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} min={1} max={16} start={2} />);

      type('9');
      type('99');
      type('0');

      expect(onChange.mock.calls).toEqual([[9], [16], [1]]);
      expect(input().value).toBe('1');
    });

    it('ignores an empty box', () => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} min={1} max={16} start={2} />);

      type('');

      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('with a wide range, settled on blur', () => {
    const mount = (onChange = vi.fn()) => {
      render(<Harness onChange={onChange} clampOn="blur" min={20} max={400} start={160} />);
      return onChange;
    };

    it('lets a number be typed digit by digit, without jumping to the minimum on the first digit', () => {
      const onChange = mount();

      type('1');
      expect(input().value).toBe('1');
      type('15');
      expect(input().value).toBe('15');
      type('150');

      expect(input().value).toBe('150');
      expect(onChange.mock.calls).toEqual([[150]]);
    });

    it('applies a number that is in range as it is typed', () => {
      const onChange = mount();

      type('200');

      expect(onChange).toHaveBeenCalledExactlyOnceWith(200);
    });

    it('pulls a number out of range back into it when the box is left', () => {
      const onChange = mount();

      type('9999');
      expect(onChange).not.toHaveBeenCalled();
      fireEvent.blur(input());

      expect(onChange).toHaveBeenCalledExactlyOnceWith(400);
      expect(input().value).toBe('400');
    });

    it('goes back to the kept value when the box is left empty or with junk', () => {
      const onChange = mount();

      type('');
      fireEvent.blur(input());

      expect(onChange).not.toHaveBeenCalled();
      expect(input().value).toBe('160');
    });
  });
});
