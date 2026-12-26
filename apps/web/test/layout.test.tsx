import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followDevice, layoutFor, useLayout, useTouch } from '../src/ui/layout.ts';
import { fakeScreen, matchesOn } from './support/screen.ts';

const layoutOn = (width: number, height: number, coarse = false) =>
  layoutFor(matchesOn({ width, height, coarse }));

describe('the layout rule', () => {
  it('gives the laptop layout from 1200 px, whatever the pointer is', () => {
    expect(layoutOn(1200, 800)).toBe('desktop');
    expect(layoutOn(1440, 900)).toBe('desktop');
    expect(layoutOn(1366, 1024, true)).toBe('desktop');
  });

  it('gives the phone layout up to 700 px, and to a phone on its side', () => {
    expect(layoutOn(390, 844, true)).toBe('phone');
    expect(layoutOn(700, 900)).toBe('phone');
    expect(layoutOn(844, 390, true)).toBe('phone');
    expect(layoutOn(932, 430, true)).toBe('phone');
  });

  it('gives the tablet layout to the rest, also to a low window with a mouse', () => {
    expect(layoutOn(820, 1180, true)).toBe('tablet');
    expect(layoutOn(1180, 820, true)).toBe('tablet');
    expect(layoutOn(1000, 450)).toBe('tablet');
    expect(layoutOn(1199, 800)).toBe('tablet');
  });
});

describe('following the device', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('marks the page, tells the components when the device turns, and stops when told', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const turnTo = fakeScreen({ width: 390, height: 844, coarse: true });
    const stop = followDevice();
    const { result } = renderHook(() => ({ layout: useLayout(), touch: useTouch() }));
    expect(document.documentElement.dataset['layout']).toBe('phone');
    expect(result.current).toEqual({ layout: 'phone', touch: true });

    act(() => {
      turnTo({ width: 1280, height: 800, coarse: true });
    });
    expect(document.documentElement.dataset['layout']).toBe('desktop');
    expect(result.current).toEqual({ layout: 'desktop', touch: true });

    act(() => {
      stop();
      turnTo({ width: 390, height: 844, coarse: true });
    });
    expect(result.current).toEqual({ layout: 'desktop', touch: false });
  });

  it('keeps the laptop layout where the browser has no matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    const stop = followDevice();
    expect(document.documentElement.dataset['layout']).toBe('desktop');
    stop();
  });
});
