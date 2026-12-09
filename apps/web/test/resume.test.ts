import { afterEach, describe, expect, it, vi } from 'vitest';
import { saves } from '../src/sync/saves.ts';
import {
  emptyResume,
  flushResume,
  parseResume,
  pullResume,
  readResume,
  rememberPath,
  rememberPieceScore,
  rememberScore,
  rememberLooped,
  rememberTimer,
  rememberTrouble,
  rememberViewMode,
  rememberZoom,
  savedLooped,
  savedTrouble,
  savedViewMode,
  savedZoom,
  savedTimer,
  scoreKey,
  shouldResumeTo,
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

  it('only resumes from the front page, and only to a known kind of place', () => {
    const at = (path: string | null) => ({
      ...emptyResume(),
      lastPath: path === null ? null : { path, at: 1 },
    });
    expect(shouldResumeTo('/', at('/piece/romanza'))).toBe('/piece/romanza');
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
});
