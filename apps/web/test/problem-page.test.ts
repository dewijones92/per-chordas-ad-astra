import { NOT_SUPPORTED, ProblemDevice } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceFacts, deviceLine } from '../src/problem/device-facts.ts';
import { PageWatch } from '../src/problem/page-watch.ts';

const observers = new Map<string, FakeObserver>();

class FakeObserver {
  static supportedEntryTypes = ['longtask', 'long-animation-frame'];
  readonly disconnect = vi.fn();
  constructor(private readonly heard: (list: { getEntries: () => object[] }) => void) {}
  observe({ type }: { type: string }): void {
    observers.set(type, this);
  }
  see(...entries: object[]): void {
    this.heard({ getEntries: () => entries });
  }
}

beforeEach(() => {
  observers.clear();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('watching the page while recording', () => {
  it('says that a browser cannot tell how long the page was stuck', () => {
    vi.stubGlobal('PerformanceObserver', undefined);
    const watch = new PageWatch(vi.fn());
    expect(watch.takeTasks()).toBe(NOT_SUPPORTED);
    expect(watch.takeFrames()).toBe(NOT_SUPPORTED);
    watch.stop();
  });

  it('counts the times the page was stuck, and writes down what held the longest frame', () => {
    vi.stubGlobal('PerformanceObserver', FakeObserver);
    const say = vi.fn();
    const watch = new PageWatch(say);
    observers.get('longtask')?.see({ duration: 60 }, { duration: 90 });
    observers.get('long-animation-frame')?.see(
      { duration: 60 },
      {
        duration: 180,
        scripts: [
          { duration: 20, sourceURL: 'small.js', invoker: 'a' },
          { duration: 150, sourceURL: 'big.js', invoker: 'b' },
        ],
      },
      { duration: 120 },
    );
    expect(watch.takeTasks()).toEqual({ count: 2, longestMs: 90 });
    expect(watch.takeTasks()).toEqual({ count: 0, longestMs: 0 });
    expect(watch.takeFrames()).toEqual({ count: 3, longestMs: 180 });
    expect(say).toHaveBeenCalledExactlyOnceWith(
      'page',
      'a frame took 180 ms, most of it 150 ms in b big.js',
    );
    watch.stop();
    for (const observer of observers.values()) expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it('writes down a promise that failed and a page that was hidden, until it stops', () => {
    const say = vi.fn();
    const watch = new PageWatch(say);
    const failed = () => Object.assign(new Event('unhandledrejection'), { reason: 'no luck' });
    window.dispatchEvent(failed());
    document.dispatchEvent(new Event('visibilitychange'));
    expect(say.mock.calls).toEqual([
      ['crash', 'a promise failed and nobody caught it no luck'],
      ['page', `the page is now ${document.visibilityState}`],
    ]);
    watch.stop();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(say).toHaveBeenCalledTimes(2);
  });
});

describe('what kind of device it is', () => {
  const phone = (more: object) => ({ userAgent: 'Android', ...more }) as unknown as Navigator;

  it('takes what the browser tells, also what it tells a moment later', async () => {
    const facts = new DeviceFacts(
      phone({
        brave: {},
        hardwareConcurrency: 8,
        deviceMemory: 4,
        connection: { saveData: true },
        getBattery: () => Promise.resolve({ level: 0.456, charging: true }),
        userAgentData: { getHighEntropyValues: () => Promise.resolve({ model: 'Phone 9' }) },
      }),
    );
    expect(facts.now().battery).toBe(NOT_SUPPORTED);
    await vi.waitFor(() => {
      expect(facts.now()).toMatchObject({
        brave: true,
        model: 'Phone 9',
        cores: 8,
        memoryGb: 4,
        savesData: true,
        battery: { level: 0.46, charging: true },
      });
    });
    expect(ProblemDevice.safeParse(facts.now()).success).toBe(true);
    expect(deviceLine(facts.now())).toBe('Phone 9, desktop, 8 cores, Android');
  });

  it('does without what the browser does not tell, or refuses to', async () => {
    const facts = new DeviceFacts(
      phone({ getBattery: () => Promise.reject(new Error('not allowed')) }),
    );
    await vi.waitFor(() => {
      expect(console.info).toHaveBeenCalledOnce();
    });
    expect(facts.now()).toMatchObject({
      brave: false,
      model: NOT_SUPPORTED,
      cores: NOT_SUPPORTED,
      battery: NOT_SUPPORTED,
      savesData: NOT_SUPPORTED,
    });
  });
});
