import { mergeResume, ResumeState } from '@pcaa/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saves } from '../src/sync/saves.ts';
import {
  emptyResume,
  flushResume,
  forgetDeadPiece,
  forgetPiece,
  forgetPieceOnceLeft,
  parseResume,
  pullResume,
  readResume,
  rememberLooper,
  rememberOpened,
  rememberPath,
  rememberPieceScore,
  rememberScore,
  rememberLooped,
  rememberSessionRounds,
  rememberTimer,
  rememberTrouble,
  rememberViewMode,
  rememberZoom,
  savedLooped,
  savedSessionRounds,
  savedTrouble,
  savedViewMode,
  savedZoom,
  savedTimer,
  markResumedTo,
  onResumeFlush,
  scoreKey,
  shouldResumeTo,
  takeResumedTo,
  updateResume,
} from '../src/resume/resume.ts';

describe('resume store', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('round-trips where you were, stamping each entry', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    rememberPath('/piece/romanza');
    rememberScore(scoreKey('romanza', 'a.pdf'), { page: 3, y: 120 });
    rememberPieceScore('romanza', 'a.pdf');
    const state = readResume();
    expect(state.lastPath?.path).toBe('/piece/romanza');
    expect(state.scores['romanza/a.pdf']).toMatchObject({ page: 3, y: 120 });
    expect(state.pieceScore['romanza']?.file).toBe('a.pdf');
    expect(state.lastPath?.at).toBeGreaterThan(0);
  });

  it('clears a timer with a stamped tombstone so other devices clear it too', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    rememberTimer('p', { accumulatedMs: 5000, startedAt: 1 });
    expect(savedTimer('p')).toEqual({ accumulatedMs: 5000, startedAt: 1 });
    rememberTimer('p', null);
    expect(savedTimer('p')).toBeNull();
    expect(readResume().timers['p']?.at).toBeGreaterThan(0);
  });

  it("drops this browser's cached place when a different person signs in, and says whose cache it pushes", async () => {
    const reply = (person: string, body: unknown = {}) =>
      new Response(JSON.stringify(body), { headers: { 'x-person': person } });
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(reply('dewi', { lastPath: { path: '/piece/his', at: 5 } })),
    );
    vi.stubGlobal('fetch', fetchMock);
    await pullResume();
    rememberTimer('p', { accumulatedMs: 5000, startedAt: 1 });
    expect(readResume().lastPath?.path).toBe('/piece/his');

    fetchMock.mockImplementation(() =>
      Promise.resolve(reply('partner', { lastPath: { path: '/piece/hers', at: 4 } })),
    );
    await pullResume();
    expect(readResume().lastPath?.path).toBe('/piece/hers');
    expect(savedTimer('p')).toBeNull();

    flushResume();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true);
    });
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1];
    expect(new Headers(put?.headers).get('x-resume-person')).toBe('partner');
  });

  it('asks the writers for what they hold before it pushes, whatever order they registered in', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(new Response('{}')),
    );
    vi.stubGlobal('fetch', fetchMock);
    const stop = onResumeFlush(() => {
      rememberTimer('p', { accumulatedMs: 7000, startedAt: 3 });
    });
    const failing = onResumeFlush(() => {
      throw new Error('a writer broke');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    flushResume();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true);
    });
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1];
    const sent = JSON.parse(put?.body as string) as { timers: Record<string, unknown> };
    expect(sent.timers['p']).toMatchObject({ accumulatedMs: 7000 });
    expect(put?.keepalive).toBe(true);

    stop();
    failing();
    fetchMock.mockClear();
    rememberTimer('p', { accumulatedMs: 1, startedAt: 3 });
    flushResume();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true);
    });
    expect(savedTimer('p')).toEqual({ accumulatedMs: 1, startedAt: 3 });
  });

  it('survives missing, corrupt or wrongly shaped data', () => {
    expect(parseResume(null)).toEqual(emptyResume());
    expect(parseResume('{oops')).toEqual(emptyResume());
    expect(parseResume('[1,2]')).toEqual(emptyResume());
    expect(parseResume('{"lastPath":{"path":5,"at":1}}')).toEqual(emptyResume());
  });

  it('pulls the server copy and keeps the newest of each entry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    rememberPath('/log');
    const local = readResume().lastPath?.at ?? 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              lastPath: { path: '/piece/phone', at: local + 10 },
              scores: { 'x/x.pdf': { page: 2, y: 0, at: 1 } },
            }),
          ),
        ),
      ),
    );
    await pullResume();
    expect(readResume().lastPath?.path).toBe('/piece/phone');
    expect(readResume().scores['x/x.pdf']?.page).toBe(2);
  });

  it('keeps working when the server cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    rememberPath('/tools');
    await pullResume();
    flushResume();
    expect(readResume().lastPath?.path).toBe('/tools');
  });

  it.each([
    ['the server refuses it', () => Promise.resolve(new Response('', { status: 502 })), '502'],
    ['the server cannot be reached', () => Promise.reject(new Error('offline')), 'offline'],
  ])(
    'tells the sync pill the place is not synced when %s, and clears it when a push works',
    async (_when, fail, why) => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const fetchMock = vi.fn(fail);
      vi.stubGlobal('fetch', fetchMock);
      rememberPath('/piece/a');

      flushResume();
      await vi.waitFor(() => {
        expect(saves.getSnapshot().placeError).toEqual(expect.stringContaining(why));
      });
      expect(saves.getSnapshot().lastError).toBeNull();

      fetchMock.mockImplementation(() => Promise.resolve(new Response('{}')));
      flushResume();
      await vi.waitFor(() => {
        expect(saves.getSnapshot().placeError).toBeNull();
      });
    },
  );

  it('leaves an expired sign-in to its own handling, not as an unsynced place', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    flushResume();
    await vi.waitFor(() => {
      expect(saves.getSnapshot().placeError).toBeNull();
    });
    saves.setAuthExpired(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 401 }))),
    );
    flushResume();
    await vi.waitFor(() => {
      expect(saves.getSnapshot().authExpired).toBe(true);
    });
    expect(saves.getSnapshot().placeError).toBeNull();
    saves.setAuthExpired(false);
  });

  it('marks sign-in expired when /api/resume returns the sign-in HTML page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response('<!doctype html><a href="/oauth2/start">Sign in</a>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
        ),
      ),
    );
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    saves.setAuthExpired(false);
    await pullResume();
    expect(saves.getSnapshot().authExpired).toBe(true);
    saves.setAuthExpired(false);
  });

  it('pushes the local state to the server after a pause', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);
    rememberPath('/piece/a');
    rememberPath('/piece/b');
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    ) as { lastPath: { path: string } };
    expect(body.lastPath.path).toBe('/piece/b');
  });

  it('forgets a deleted piece in this browser, so the next push cannot bring it back', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    rememberOpened('romanza');
    rememberOpened('etude');
    rememberScore(scoreKey('romanza', 'a.pdf'), { page: 3, y: 120 });
    rememberScore(scoreKey('etude', 'a.pdf'), { page: 1, y: 0 });
    rememberPath('/piece/romanza');
    forgetPiece('romanza');
    const state = readResume();
    expect(Object.keys(state.opened)).toEqual(['etude']);
    expect(Object.keys(state.scores)).toEqual(['etude/a.pdf']);
    expect(state.lastPath).toBeNull();
  });

  it('drops its own old copy of a piece the server says was deleted, and does not pass the mark on', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    rememberOpened('romanza');
    rememberOpened('etude');
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ forgotten: { romanza: Date.now() + 1000 } }), {
            headers: { 'content-type': 'application/json' },
          }),
        ),
      ),
    );
    await pullResume();
    expect(Object.keys(readResume().opened)).toEqual(['etude']);
    expect(localStorage.getItem('pcaa.resume.v2')).not.toContain('romanza');
  });

  it('forgets a deleted piece once its page has gone, so what the page records on leaving is forgotten too', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    rememberOpened('romanza');
    forgetPieceOnceLeft('romanza');
    expect(readResume().opened).toHaveProperty('romanza');
    rememberOpened('romanza');
    await vi.advanceTimersByTimeAsync(0);
    expect(readResume().opened).toEqual({});
  });

  it('asks the server to forget a piece it finds gone, and forgets it here whatever the server says', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    rememberOpened('romanza');
    await forgetDeadPiece('romanza');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/resume/pieces/romanza');
    expect(call?.[1]?.method).toBe('DELETE');
    expect(readResume().opened).toEqual({});

    rememberOpened('etude');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    await expect(forgetDeadPiece('etude')).resolves.toBeUndefined();
    expect(readResume().opened).toEqual({});
  });

  it('remembers once that it opened on a place by resuming, so a missing piece sends you to the library', () => {
    expect(takeResumedTo('/piece/a')).toBe(false);
    markResumedTo('/piece/a');
    expect(takeResumedTo('/piece/b')).toBe(false);
    expect(takeResumedTo('/piece/a')).toBe(true);
    expect(takeResumedTo('/piece/a')).toBe(false);
  });

  it('only resumes from the front page, and only to a known kind of place', () => {
    const at = (path: string | null) => ({
      ...emptyResume(),
      lastPath: path === null ? null : { path, at: 1 },
    });
    expect(shouldResumeTo('/', at('/piece/romanza'))).toBe('/piece/romanza');
    expect(shouldResumeTo('/', at('/piece/romanza/versions'))).toBe('/piece/romanza/versions');
    expect(shouldResumeTo('/', at('/piece/romanza/elsewhere'))).toBeNull();
    expect(shouldResumeTo('/', at('/log'))).toBe('/log');
    expect(shouldResumeTo('/log', at('/piece/romanza'))).toBeNull();
    expect(shouldResumeTo('/', at('/'))).toBeNull();
    expect(shouldResumeTo('/', at(null))).toBeNull();
    expect(shouldResumeTo('/', at('https://evil.example/'))).toBeNull();
    expect(shouldResumeTo('/', at('/piece/../../x'))).toBeNull();
  });

  it('remembers zoom per score and the page layout, reading the old per-browser layout first', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    expect(savedZoom(scoreKey('a', 'a.pdf'))).toBeNull();
    rememberZoom(scoreKey('a', 'a.pdf'), 1.3);
    expect(savedZoom(scoreKey('a', 'a.pdf'))).toBe(1.3);
    expect(savedZoom(scoreKey('b', 'b.pdf'))).toBeNull();

    expect(savedViewMode()).toBe('page');
    localStorage.setItem('pcaa.score.view.v1', 'spread');
    expect(savedViewMode()).toBe('spread');
    localStorage.setItem('pcaa.score.view.v1', 'bogus');
    expect(savedViewMode()).toBe('page');
    rememberViewMode('width');
    expect(savedViewMode()).toBe('width');
  });

  it('remembers the timed session’s two-rounds switch, off to begin with, stamped each time', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    expect(savedSessionRounds()).toBe(false);
    rememberSessionRounds(true);
    expect(savedSessionRounds()).toBe(true);
    expect(readResume().sessionRounds?.at).toBeGreaterThan(0);
    rememberSessionRounds(false);
    expect(savedSessionRounds()).toBe(false);
    expect(readResume().sessionRounds).toMatchObject({ on: false });
  });

  it('remembers which bars you find hard per file, and a clear is a stamped empty entry that other devices clear too', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    const key = scoreKey('waltz', 'waltz.musicxml');
    expect(savedTrouble(key)).toEqual({});
    rememberTrouble(key, { '1': { heat: 0.51, plays: 2 }, '4': { heat: 0.3, plays: 1 } });
    expect(savedTrouble(key)).toEqual({
      '1': { heat: 0.51, plays: 2 },
      '4': { heat: 0.3, plays: 1 },
    });
    expect(readResume().trouble[key]?.at).toBeGreaterThan(0);
    expect(savedTrouble(scoreKey('other', 'other.musicxml'))).toEqual({});

    rememberTrouble(key, {});
    expect(savedTrouble(key)).toEqual({});
    expect(readResume().trouble[key]).toMatchObject({ bars: {} });
    expect(readResume().trouble[key]?.at).toBeGreaterThan(0);
  });

  it('remembers which stretches were looped per file, and they survive being parsed back', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}'))),
    );
    const key = scoreKey('waltz', 'waltz.musicxml');
    const span = (passes: number) => ({
      range: { from: 4, to: 6, bars: 3 },
      passes,
      top: 0.7,
      last: 1_000,
      day: '2026-12-08',
      dayPasses: passes,
    });
    expect(savedLooped(key)).toEqual({});
    rememberLooped(key, { '4.0-6.0x3': span(2) });
    expect(savedLooped(key)).toEqual({ '4.0-6.0x3': span(2) });
    expect(savedLooped(scoreKey('other', 'other.musicxml'))).toEqual({});
    expect(parseResume(JSON.stringify(readResume())).looped[key]).toEqual({
      '4.0-6.0x3': span(2),
    });
  });

  it('does not bring a moved ribbon back when the server answers with a copy that still holds it', async () => {
    const key = scoreKey('waltz', 'waltz.musicxml');
    const span = (passes: number) => ({
      range: { from: 4, to: 6, bars: 3 },
      passes,
      top: 0.7,
      last: 1_000,
      day: '2026-12-08',
      dayPasses: passes,
    });
    const OLD = '4.0-6.0x3';
    const NEW = '5.0-7.0x3';
    const server = { ...emptyResume(), looped: { [key]: { [OLD]: span(8) } } };
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify(server)))),
    );
    rememberLooped(key, { [OLD]: span(8) });
    rememberLooped(key, { [NEW]: span(9) }, [OLD]);
    expect(readResume().loopedGone[key]?.[OLD]).toBeGreaterThan(0);

    await pullResume();

    expect(Object.keys(savedLooped(key))).toEqual([NEW]);
  });

  describe('when the page closes with a state too big for a keepalive request', () => {
    const KEEPALIVE_CAP_BYTES = 65_536;
    const stamps = (count: number, from: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`old-piece-${String(i)}`, { at: from + i }]),
      );

    const bigServer = (): ResumeState => ({
      ...emptyResume(),
      opened: stamps(2500, 1_700_000_000_000),
    });

    const serverHolding = (server: ResumeState) =>
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              init?.method === 'PUT'
                ? mergeResume(server, ResumeState.parse(JSON.parse(init.body as string)))
                : server,
            ),
          ),
        ),
      );

    const putsOf = (fetchMock: ReturnType<typeof serverHolding>): RequestInit[] =>
      fetchMock.mock.calls.flatMap(([, init]) => (init?.method === 'PUT' ? [init] : []));

    const settle = () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });

    it('sends only what changed since the server last answered, so it fits and still carries the change', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const fetchMock = serverHolding(bigServer());
      vi.stubGlobal('fetch', fetchMock);
      await pullResume();
      expect(JSON.stringify(readResume()).length).toBeGreaterThan(KEEPALIVE_CAP_BYTES);
      const stop = onResumeFlush(() => {
        rememberTimer('p', { accumulatedMs: 7000, startedAt: 3 });
      });

      flushResume();
      await vi.waitFor(() => {
        expect(putsOf(fetchMock)).toHaveLength(1);
      });
      stop();

      const put = putsOf(fetchMock)[0];
      const body = put?.body as string;
      expect(body.length).toBeLessThan(2000);
      expect(put?.keepalive).toBe(true);
      const sent = JSON.parse(body) as { timers: Record<string, unknown>; opened: object };
      expect(sent.timers['p']).toMatchObject({ accumulatedMs: 7000 });
      expect(sent.opened).toEqual({});
    });

    it('measures the change from what the server last confirmed, not from the first pull', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const fetchMock = serverHolding(bigServer());
      vi.stubGlobal('fetch', fetchMock);
      await pullResume();
      const stop = onResumeFlush(() => {
        rememberTimer('p', { accumulatedMs: 7000, startedAt: 3 });
      });
      flushResume();
      await vi.waitFor(() => {
        expect(putsOf(fetchMock)).toHaveLength(1);
      });
      await settle();
      stop();

      rememberLooper('p', { track: 't.wav', positionSec: 2, rate: 1, loop: null, looping: true });
      flushResume();
      await vi.waitFor(() => {
        expect(putsOf(fetchMock)).toHaveLength(2);
      });

      const second = JSON.parse(putsOf(fetchMock)[1]?.body as string) as {
        timers: Record<string, unknown>;
        loopers: Record<string, unknown>;
      };
      expect(second.timers).toEqual({});
      expect(Object.keys(second.loopers)).toEqual(['p']);
    });

    it('sends a body that is still over the limit without keepalive, rather than have the browser refuse it', async () => {
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const fetchMock = serverHolding(emptyResume());
      vi.stubGlobal('fetch', fetchMock);
      await pullResume();
      updateResume((state) => ({ ...state, opened: stamps(3000, 1_800_000_000_000) }));

      flushResume();
      await vi.waitFor(() => {
        expect(putsOf(fetchMock)).toHaveLength(1);
      });

      const put = putsOf(fetchMock)[0];
      expect((put?.body as string).length).toBeGreaterThan(KEEPALIVE_CAP_BYTES);
      expect(put?.keepalive).toBe(false);
    });

    it('still sends the whole state when the push is not the page closing', async () => {
      vi.useFakeTimers();
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const fetchMock = serverHolding(bigServer());
      vi.stubGlobal('fetch', fetchMock);
      await pullResume();
      rememberTimer('p', { accumulatedMs: 7000, startedAt: 3 });

      await vi.advanceTimersByTimeAsync(1100);

      const put = putsOf(fetchMock)[0];
      const sent = JSON.parse(put?.body as string) as { opened: object; timers: object };
      expect(put?.keepalive).toBe(false);
      expect(Object.keys(sent.opened)).toHaveLength(2500);
      expect(Object.keys(sent.timers)).toEqual(['p']);
    });
  });
});
