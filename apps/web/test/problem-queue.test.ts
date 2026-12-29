import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, AuthExpiredError } from '../src/api/errors.ts';
import { MAX_KEPT, ReportQueue } from '../src/problem/report-queue.ts';
import { MemoryFileStore } from '../src/storage/idb-store.ts';

const receipt = (key: string) => Promise.resolve({ id: `id-of-${key}` });

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('keeping a recording until the server has it', () => {
  it('writes it down before it is sent, and forgets it only once there is a receipt', async () => {
    const store = new MemoryFileStore();
    const send = vi.fn(async (key: string, body: string) => {
      expect(await store.readText([key])).toBe(body);
      return receipt(key);
    });
    const queue = new ReportQueue(store, send);
    await queue.keep('piano-a', 'body a');
    expect(queue.now().keys).toEqual(['piano-a']);
    await queue.sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a', 'body a');
    expect(queue.receiptFor('piano-a')).toBe('id-of-piano-a');
    expect(queue.now()).toEqual({ keys: [], why: null, sending: false });
    expect(await store.list([])).toEqual([]);
  });

  it('sends it again later with the same key and the same words, after a new start too', async () => {
    const store = new MemoryFileStore();
    const send = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    const before = new ReportQueue(store, send);
    await before.keep('piano-a', 'body a');
    await before.keep('piano-b', 'body b');
    await before.sendAll();
    expect(send).toHaveBeenCalledOnce();
    expect(before.now()).toEqual({
      keys: ['piano-a', 'piano-b'],
      why: 'Failed to fetch',
      sending: false,
    });

    const again = vi.fn(receipt);
    const after = new ReportQueue(store, again);
    await Promise.all([after.sendAll(), after.sendAll()]);
    expect(again.mock.calls).toEqual([
      ['piano-a', 'body a'],
      ['piano-b', 'body b'],
    ]);
    expect(after.now().keys).toEqual([]);
  });

  it.each<[string, Error]>([
    ['the sign-in ran out', new AuthExpiredError()],
    ['the report box is full', new ApiError(503, 'full')],
    ['the report box is switched off', new ApiError(404, 'off')],
  ])('stops trying the rest when %s, and keeps them all', async (_why, error) => {
    const send = vi.fn(() => Promise.reject(error));
    const queue = new ReportQueue(new MemoryFileStore(), send);
    await queue.keep('piano-a', 'a');
    await queue.keep('piano-b', 'b');
    await queue.sendAll();
    expect(send).toHaveBeenCalledOnce();
    expect(queue.now().keys).toHaveLength(2);
  });

  it('goes on to the next when the server refuses one, says why, and lets the person throw it away', async () => {
    const send = vi.fn((key: string) =>
      key === 'piano-a' ? Promise.reject(new ApiError(400, 'not good')) : receipt(key),
    );
    const queue = new ReportQueue(new MemoryFileStore(), send);
    await queue.keep('piano-a', 'a');
    await queue.keep('piano-b', 'b');
    await queue.sendAll();
    expect(queue.now()).toMatchObject({ keys: ['piano-a'], why: 'not good' });
    await queue.throwAway();
    expect(queue.now()).toMatchObject({ keys: [], why: null });
  });

  it('keeps the newest few, never more', async () => {
    const queue = new ReportQueue(new MemoryFileStore(), receipt);
    for (let i = 0; i <= MAX_KEPT; i++) await queue.keep(`piano-${String(i)}`, 'x');
    expect(queue.now().keys).toHaveLength(MAX_KEPT);
    expect(queue.now().keys).not.toContain('piano-0');
  });

  it('has the whole recording arrive, also when another tab sent the draft while it still ran', async () => {
    const store = new MemoryFileStore();
    const box = new Map<string, string>();
    const send = (key: string, body: string) => {
      if (!box.has(key)) box.set(key, body);
      return receipt(key);
    };
    const recording = new ReportQueue(store, send);
    await recording.keepDraft('piano-a', 'half');
    await new ReportQueue(store, send).sendAll();
    expect([...box.values()]).toEqual(['half']);
    await recording.keep('piano-a', 'whole');
    await recording.sendAll();
    expect([...box.values()]).toEqual(['half', 'whole']);
    expect(await store.list([])).toEqual([]);
  });

  it('drops the draft once the whole recording is written down, also one still being written', async () => {
    const store = new MemoryFileStore();
    const send = vi.fn(receipt);
    const queue = new ReportQueue(store, send);
    const drafting = queue.keepDraft('piano-a', 'half');
    await queue.keep('piano-a', 'whole');
    await drafting;
    expect(await store.list([])).toEqual(['piano-a']);
    await queue.keepDraft('piano-b', 'half');
    expect(queue.keepAtTheLastMoment('piano-b', 'whole b')).toBe(true);
    await new ReportQueue(store, send).sendAll();
    expect(send.mock.calls).toEqual([
      ['piano-a', 'whole'],
      ['piano-b', 'whole b'],
    ]);
  });

  it('does not send the draft of a recording that still runs, but does after a new start', async () => {
    const store = new MemoryFileStore();
    const send = vi.fn(receipt);
    const queue = new ReportQueue(store, send);
    await queue.keepDraft('piano-a', 'half');
    await queue.sendAll();
    expect(send).not.toHaveBeenCalled();
    await new ReportQueue(store, send).sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a-draft', 'half');
  });

  it('takes over what a closing page held in the quick storage, and lets go once it is stored', async () => {
    const store = new MemoryFileStore();
    expect(new ReportQueue(store, receipt).keepAtTheLastMoment('piano-a', 'body a')).toBe(true);
    expect(await store.list([])).toEqual([]);
    const later = new ReportQueue(store, () => Promise.reject(new TypeError('Failed to fetch')));
    await later.sendAll();
    expect(await store.readText(['piano-a'])).toBe('body a');
    expect(localStorage).toHaveLength(0);
    const send = vi.fn(receipt);
    await new ReportQueue(store, send).sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a', 'body a');
  });

  it('says so when the quick storage is full, so that it is kept the usual way', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const queue = new ReportQueue(new MemoryFileStore(), receipt);
    expect(queue.keepAtTheLastMoment('piano-a', 'body a')).toBe(false);
  });

  it('still sends when the browser will not keep anything', async () => {
    const no = () => Promise.reject(new Error('no storage'));
    const send = vi.fn(receipt);
    const queue = new ReportQueue({ readText: no, writeText: no, remove: no, list: no }, send);
    await queue.keep('piano-a', 'body a');
    expect(queue.now().keys).toEqual(['piano-a']);
    await queue.sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a', 'body a');
    expect(queue.now().keys).toEqual([]);
  });
});
