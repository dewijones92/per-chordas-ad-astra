import { describe, expect, it, vi } from 'vitest';
import { browserGate, type TabLocks } from '../src/storage/browser-gate.ts';

function fakeLocks() {
  let last: Promise<unknown> = Promise.resolve();
  const names: string[] = [];
  const request = (name: string, job: () => Promise<unknown>) => {
    names.push(name);
    const run = last.then(job);
    last = run.catch(() => undefined);
    return run;
  };
  return { names, locks: { request } as unknown as TabLocks };
}

describe('the lock between tabs on the browser’s own store', () => {
  it('lets a second tab in only when the first has finished its check and its write', async () => {
    const { names, locks } = fakeLocks();
    const [one, two] = [browserGate(locks), browserGate(locks)];
    const steps: string[] = [];
    const save = (tab: string) => async () => {
      steps.push(`${tab} checks`);
      await Promise.resolve();
      steps.push(`${tab} writes`);
      return tab;
    };

    expect(await Promise.all([one.write(save('one')), two.write(save('two'))])).toEqual([
      'one',
      'two',
    ]);

    expect(steps).toEqual(['one checks', 'one writes', 'two checks', 'two writes']);
    expect(new Set(names).size).toBe(1);
  });

  it('passes a refusal on and lets the next save in', async () => {
    const gate = browserGate(fakeLocks().locks);
    await expect(gate.write(() => Promise.reject(new Error('stale')))).rejects.toThrow('stale');
    expect(await gate.write(() => Promise.resolve('next'))).toBe('next');
  });

  it('still saves in a browser that has no such lock', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect(await browserGate(undefined).write(() => Promise.resolve('saved'))).toBe('saved');
    vi.restoreAllMocks();
  });
});
