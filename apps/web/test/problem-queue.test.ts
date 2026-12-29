import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, AuthExpiredError } from '../src/api/errors.ts';
import { MAX_KEPT, ReportQueue } from '../src/problem/report-queue.ts';
import { MemoryFileStore } from '../src/storage/idb-store.ts';

const receipt = (key: string) => Promise.resolve({ id: `id-of-${key}` });

function neverWrites(): MemoryFileStore {
  const store = new MemoryFileStore();
  vi.spyOn(store, 'writeText').mockReturnValue(new Promise(() => undefined));
  return store;
}

function nothingFitsInTheQuickStorage(): void {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
}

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
    expect(queue.now()).toEqual({ keys: [], notStored: [], why: null, sending: false });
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
      notStored: [],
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
    const queue = new ReportQueue(store, receipt);
    const drafting = queue.keepDraft('piano-a', 'half');
    await queue.keep('piano-a', 'whole');
    await drafting;
    expect(await store.list([])).toEqual(['piano-a']);
  });

  it('does not send the draft of a recording that still runs, but does after a new start', async () => {
    const store = new MemoryFileStore();
    const send = vi.fn(receipt);
    const queue = new ReportQueue(store, send);
    await queue.keepDraft('piano-a', 'a third');
    await queue.keepDraft('piano-a', 'half');
    await queue.sendAll();
    expect(send).not.toHaveBeenCalled();
    await new ReportQueue(store, send).sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a-draft-0002', 'half');
    expect(await store.list([])).toEqual([]);
  });

  it('keeps the newer draft when another tab is still sending the older one', async () => {
    const store = new MemoryFileStore();
    const recording = new ReportQueue(store, receipt);
    await recording.keepDraft('piano-a', 'a third');
    const send = vi.fn(async (key: string) => {
      await recording.keepDraft('piano-a', 'half');
      return receipt(key);
    });
    await new ReportQueue(store, send).sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a-draft-0001', 'a third');
    expect(await store.readText(['piano-a-draft-0002'])).toBe('half');
  });

  it('keeps the draft when the whole recording can be written down nowhere, until that is sent', async () => {
    const store = new MemoryFileStore();
    let online = false;
    const send = vi.fn((key: string) =>
      online ? receipt(key) : Promise.reject(new TypeError('Failed to fetch')),
    );
    const queue = new ReportQueue(store, send);
    await queue.keepDraft('piano-a', 'half');
    vi.spyOn(store, 'writeText').mockRejectedValue(new Error('full'));
    nothingFitsInTheQuickStorage();
    await queue.keep('piano-a', 'whole');
    await queue.sendAll();
    expect(queue.now()).toMatchObject({ keys: ['piano-a'], notStored: ['piano-a'] });
    expect(await store.list([])).toEqual(['piano-a-draft-0001']);
    online = true;
    await queue.sendAll();
    expect(send).toHaveBeenLastCalledWith('piano-a', 'whole');
    expect(queue.now()).toMatchObject({ keys: [], notStored: [] });
    expect(await store.list([])).toEqual([]);
  });

  it('has every recording arrive when the page goes away before it is written down', async () => {
    for (const key of ['piano-a', 'piano-b'])
      void new ReportQueue(neverWrites(), receipt).keep(key, `body of ${key}`);
    const store = new MemoryFileStore();
    const later = new ReportQueue(store, () => Promise.reject(new TypeError('Failed to fetch')));
    await later.sendAll();
    expect(await store.list([])).toEqual(['piano-a', 'piano-b']);
    expect(localStorage).toHaveLength(0);
    const send = vi.fn(receipt);
    await new ReportQueue(store, send).sendAll();
    expect(send.mock.calls).toEqual([
      ['piano-a', 'body of piano-a'],
      ['piano-b', 'body of piano-b'],
    ]);
  });

  it('keeps no more than the newest few when each page goes away too early', async () => {
    const store = new MemoryFileStore();
    const noNetwork = () => Promise.reject(new TypeError('Failed to fetch'));
    for (let i = 0; i < MAX_KEPT + 2; i++) {
      void new ReportQueue(neverWrites(), noNetwork).keep(`piano-${String(i)}`, 'x');
      await new ReportQueue(store, noNetwork).sendAll();
    }
    const newest = Array.from({ length: MAX_KEPT }, (_, i) => `piano-${String(i + 2)}`);
    expect(await store.list([])).toEqual(newest);
    expect(localStorage).toHaveLength(0);
  });

  it('counts as stored what only the quick storage would take', async () => {
    const queue = new ReportQueue(null, receipt);
    await queue.keep('piano-a', 'body a');
    expect(queue.now()).toMatchObject({ keys: ['piano-a'], notStored: [] });
    const send = vi.fn(receipt);
    await new ReportQueue(null, send).sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a', 'body a');
    expect(localStorage).toHaveLength(0);
  });

  it('still sends when the browser will not keep anything', async () => {
    const no = () => Promise.reject(new Error('no storage'));
    const send = vi.fn(receipt);
    nothingFitsInTheQuickStorage();
    const queue = new ReportQueue({ readText: no, writeText: no, remove: no, list: no }, send);
    await queue.keep('piano-a', 'body a');
    expect(queue.now()).toMatchObject({ keys: ['piano-a'], notStored: ['piano-a'] });
    await queue.sendAll();
    expect(send).toHaveBeenCalledExactlyOnceWith('piano-a', 'body a');
    expect(queue.now()).toMatchObject({ keys: [], notStored: [] });
  });
});
