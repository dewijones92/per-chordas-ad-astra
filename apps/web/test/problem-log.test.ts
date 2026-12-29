import { describe, expect, it, vi } from 'vitest';
import { AppLog, lineOf, LogLines } from '../src/problem/log-lines.ts';

const event = (message: string) => ({ at: '2026-12-29T10:00:00.000Z', tag: 'info', message });

describe('the lines a recording keeps', () => {
  it('lets the oldest go when there are too many, or too much text, and counts them', () => {
    const lines = new LogLines(3, 10);
    for (const message of ['a', 'b', 'c', 'd']) lines.add(event(message));
    expect(lines.all().map(({ message }) => message)).toEqual(['b', 'c', 'd']);
    expect(lines.dropped).toBe(1);
    lines.add(event('12345678'));
    expect(lines.all().map(({ message }) => message)).toEqual(['c', 'd', '12345678']);
    expect(lines.dropped).toBe(2);
  });

  it('writes what was logged in words, and never follows it without end', () => {
    const round: Record<string, unknown> = { name: 'round' };
    round['self'] = round;
    expect(lineOf(['dewidebug x', { a: 1, b: ['c', null], d: undefined }])).toBe(
      'dewidebug x {a: 1, b: ["c", null], d: undefined}',
    );
    expect(lineOf([round])).toContain('{…}');
    expect(lineOf([new TypeError('it broke')])).toContain('TypeError: it broke');
    expect(lineOf([new Map()])).toBe('[object Map]');
    expect(lineOf([Array.from({ length: 100 }, (_, i) => i)])).toMatch(/23, …\]$/);
    expect(lineOf(['x'.repeat(100_000)]).length).toBeLessThan(10_000);
  });
});

describe('listening to the console', () => {
  const fakeConsole = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  it('passes every line on untouched, and keeps it with its time and kind', () => {
    const target = fakeConsole();
    const { info } = target;
    const log = new AppLog();
    const undo = log.followConsole(target);
    const detail = { n: 1 };
    target.info('dewidebug one', detail);
    target.warn('two');
    target.error('three');
    expect(info).toHaveBeenCalledExactlyOnceWith('dewidebug one', detail);
    expect(log.before().map(({ tag, message }) => [tag, message])).toEqual([
      ['info', 'dewidebug one {n: 1}'],
      ['warn', 'two'],
      ['error', 'three'],
    ]);
    undo();
    target.info('later');
    expect(info).toHaveBeenLastCalledWith('later');
    expect(log.before()).toHaveLength(3);
  });

  it('does not break the console when a value cannot be read', () => {
    const target = fakeConsole();
    const log = new AppLog();
    log.followConsole(target);
    const bad = {
      get boom(): string {
        throw new Error('no');
      },
    };
    expect(() => {
      target.info('dewidebug', bad);
    }).not.toThrow();
    expect(log.before()).toHaveLength(1);
  });

  it('keeps only the last lines while nothing is recorded, and tells a hearer the new ones', () => {
    const log = new AppLog(2);
    const heard = vi.fn();
    log.say('info', 'one');
    const stop = log.hear(heard);
    log.say('info', 'two');
    log.say('info', 'three');
    stop();
    log.say('info', 'four');
    expect(log.before().map(({ message }) => message)).toEqual(['three', 'four']);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
