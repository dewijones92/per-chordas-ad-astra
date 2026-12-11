import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraft } from '../src/ui/use-draft.ts';

function Field({ save }: { save: (v: string, keepalive: boolean) => Promise<void> }) {
  const [value, setValue, failed] = useDraft<string>('start', save, 500);
  return (
    <>
      <input
        aria-label="field"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
        }}
      />
      <span data-testid="failed">{failed ? 'failed' : ''}</span>
    </>
  );
}

describe('useDraft after a failed save', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const typeAndWait = async (input: HTMLInputElement, text: string, ms: number) => {
    act(() => {
      setValue(input, text);
    });
    await act(async () => {
      vi.advanceTimersByTime(ms);
      await Promise.resolve();
    });
  };

  it('says the field is not saved, keeps the edit pending, and tries again by itself', async () => {
    const save = vi
      .fn<(v: string, keepalive: boolean) => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const { getByLabelText, getByTestId } = render(<Field save={save} />);

    await typeAndWait(getByLabelText('field') as HTMLInputElement, 'abc', 500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(getByTestId('failed')).toHaveTextContent('failed');

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('abc', false);
    expect(getByTestId('failed')).toHaveTextContent('');

    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('keeps trying, slower each time, while saves keep failing', async () => {
    const save = vi
      .fn<(v: string, keepalive: boolean) => Promise<void>>()
      .mockRejectedValue(new Error('offline'));
    const { getByLabelText } = render(<Field save={save} />);

    await typeAndWait(getByLabelText('field') as HTMLInputElement, 'abc', 500);
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(1999);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('still flushes the unsaved edit, with keepalive, when the field goes away', async () => {
    const save = vi
      .fn<(v: string, keepalive: boolean) => Promise<void>>()
      .mockRejectedValue(new Error('offline'));
    const { getByLabelText, unmount } = render(<Field save={save} />);

    await typeAndWait(getByLabelText('field') as HTMLInputElement, 'abc', 500);
    expect(save).toHaveBeenCalledTimes(1);
    unmount();

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('abc', true);
  });

  it('saves a later edit after the ordinary pause, not the retry pause, and then clears the failure', async () => {
    const save = vi
      .fn<(v: string, keepalive: boolean) => Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const { getByLabelText, getByTestId } = render(<Field save={save} />);
    const input = getByLabelText('field') as HTMLInputElement;

    await typeAndWait(input, 'abc', 500);
    expect(getByTestId('failed')).toHaveTextContent('failed');
    await typeAndWait(input, 'abcd', 500);

    expect(save).toHaveBeenLastCalledWith('abcd', false);
    expect(getByTestId('failed')).toHaveTextContent('');
  });
});

describe('useDraft', () => {
  it('saves after a pause, once', () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const { getByLabelText } = render(<Field save={save} />);
    const input = getByLabelText('field') as HTMLInputElement;
    act(() => {
      input.value = '';
    });
    act(() => {
      setValue(input, 'ab');
      setValue(input, 'abc');
    });
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(save).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(save).toHaveBeenCalledExactlyOnceWith('abc', false);
    vi.useRealTimers();
  });

  it('flushes an unsaved edit with keepalive when the field goes away', () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const { getByLabelText, unmount } = render(<Field save={save} />);
    act(() => {
      setValue(getByLabelText('field') as HTMLInputElement, 'typed then left');
    });
    unmount();
    expect(save).toHaveBeenCalledExactlyOnceWith('typed then left', true);
    vi.useRealTimers();
  });

  it('does not save when nothing was edited', () => {
    const save = vi.fn();
    const { unmount } = render(<Field save={save} />);
    unmount();
    expect(save).not.toHaveBeenCalled();
  });
});

function setValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
