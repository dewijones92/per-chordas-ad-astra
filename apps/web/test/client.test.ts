import { BookmarkMark } from '@pcaa/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, AuthExpiredError } from '../src/api/client.ts';
import { saves } from '../src/sync/saves.ts';

const piece = {
  id: 'romanza',
  title: 'Romanza',
  artist: '',
  tags: [],
  notes: '',
  targetBpm: null,
  scores: [],
  tracks: [],
  bookmarks: [],
  createdAt: '2026-10-07T10:00:00.000Z',
  updatedAt: '2026-10-07T10:00:00.000Z',
};

function respond(status: number, body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status })),
    ),
  );
}

describe('api client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('parses responses with the shared schemas', async () => {
    respond(200, [piece]);
    const list = await api.listPieces();
    expect(list[0]?.title).toBe('Romanza');
  });

  it('rejects a response that does not match the schema', async () => {
    respond(200, [{ id: 'x' }]);
    await expect(api.listPieces()).rejects.toThrow();
  });

  it('turns server errors into ApiError with the server message', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    respond(422, { error: 'That file is not a PDF' });
    const error = await api
      .uploadScore('romanza', new File(['x'], 'x.pdf'))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, message: 'That file is not a PDF' });
    expect(saves.getSnapshot().lastError).toContain('That file is not a PDF');
    respond(500, 'not json');
    await expect(api.getPiece('romanza')).rejects.toMatchObject({ status: 500 });
  });

  it('handles 204 and builds encoded URLs', async () => {
    respond(204, undefined);
    await expect(api.deletePiece('romanza')).resolves.toBeUndefined();
    expect(api.fileUrl('a b', 'c.pdf')).toBe('/api/pieces/a%20b/files/c.pdf');
  });

  it('sends JSON bodies with the right method', async () => {
    respond(201, piece);
    await api.createPiece({ title: 'Romanza' });
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe('/api/pieces');
    expect(call?.[1]).toMatchObject({
      method: 'POST',
      redirect: 'manual',
      body: JSON.stringify({ title: 'Romanza' }),
    });
  });

  it('sends the hand with a hard bit best speed, and the hands-together best when none is named', async () => {
    respond(200, { files: {} });
    await api.putHardBitBest('romanza', 'a b.mscz', 'b1', 0.8, 'right');
    await api.putHardBitBest('romanza', 'a b.mscz', 'b1', 0.7);
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls[0]?.[0]).toBe('/api/pieces/romanza/hard-bits/a%20b.mscz/b1/best');
    expect(calls[0]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ bestSpeed: 0.8, hand: 'right' }),
    });
    expect(calls[1]?.[1]).toMatchObject({
      method: 'PUT',
      body: JSON.stringify({ bestSpeed: 0.7, hand: 'both' }),
    });
  });

  it('sends a cold try to its own route as the day, the moment, the speed, the hand and whether it was clean', async () => {
    respond(200, { files: {} });
    const cold = {
      day: '2026-12-09',
      at: '2026-12-09T09:30:00.000Z',
      speed: 0.65,
      hand: 'left' as const,
      clean: true,
    };
    await api.putHardBitCold('romanza', 'a b.mscz', 'b1', cold);
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe('/api/pieces/romanza/hard-bits/a%20b.mscz/b1/cold');
    expect(call?.[1]).toMatchObject({ method: 'PUT', body: JSON.stringify(cold) });
  });

  it('asks for a piece’s new bests by its id, and parses each line as a best', async () => {
    const mark = {
      kind: 'best',
      id: 'x1',
      pieceId: 'romanza',
      startedAt: '2026-12-12T09:30:00.000Z',
      key: 'romanza/a-b.pdf/m1',
      bpm: 80,
    };
    respond(200, [mark]);
    const marks = await api.listBests('ro manza');
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe('/api/bests?pieceId=ro%20manza');
    expect(marks).toEqual([mark]);

    respond(200, [{ ...mark, bpm: 80, speed: 0.8 }]);
    await expect(api.listBests('romanza')).rejects.toThrow();
  });

  it('sends the bars of one page to that page’s own URL, and null to clear it, never the whole piece', async () => {
    respond(200, { ...piece, pageBars: { 'a-b.pdf': { '2': 8 } } });

    const saved = await api.putPageBars('ro manza', 'a-b.pdf', 2, 8);
    await api.putPageBars('ro manza', 'a-b.pdf', 2, null);

    const [first, second] = vi.mocked(fetch).mock.calls;
    expect(first?.[0]).toBe('/api/pieces/ro%20manza/page-bars/a-b.pdf/2');
    expect(first?.[1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ bars: 8 }) });
    expect(second?.[1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ bars: null }) });
    expect(saved.pageBars).toEqual({ 'a-b.pdf': { '2': 8 } });
  });

  it('adds and removes a bookmark by its own id, never sending the whole list', async () => {
    respond(200, piece);
    const mark = BookmarkMark.parse({
      id: 'm 1',
      name: 'Bars 17-32',
      score: 'a-b.pdf',
      page: 2,
      y: 10,
    });
    await api.addBookmark('romanza', mark);
    await api.deleteBookmark('romanza', 'm 1');
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls[0]?.[0]).toBe('/api/pieces/romanza/bookmarks');
    expect(calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(mark) });
    expect(calls[1]?.[0]).toBe('/api/pieces/romanza/bookmarks/m%201');
    expect(calls[1]?.[1]).toMatchObject({ method: 'DELETE' });
  });

  it('saves and removes a loop by its own id, never sending a track’s whole list', async () => {
    respond(200, { tracks: {} });
    const loop = { id: 'l 1', name: 'Solo', startSec: 2, endSec: 4, rate: 0.75 };
    await api.putLoop('romanza', 'a b.wav', loop);
    await api.deleteLoop('romanza', 'a b.wav', 'l 1');
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls[0]?.[0]).toBe('/api/pieces/romanza/loops/a%20b.wav');
    expect(calls[0]?.[1]).toMatchObject({ method: 'POST', body: JSON.stringify(loop) });
    expect(calls[1]?.[0]).toBe('/api/pieces/romanza/loops/a%20b.wav/l%201');
    expect(calls[1]?.[1]).toMatchObject({ method: 'DELETE' });
  });

  it('adds and removes one piece on a setlist by its own URL, never sending the whole document', async () => {
    respond(200, { setlists: [{ id: 'warm up', name: 'Warm-ups', pieceIds: ['romanza'] }] });
    await api.addToSetlist('warm up', 'romanza');
    await api.removeFromSetlist('warm up', 'romanza');
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls[0]?.[0]).toBe('/api/setlists/warm%20up/pieces');
    expect(calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ pieceId: 'romanza' }),
    });
    expect(calls[1]?.[0]).toBe('/api/setlists/warm%20up/pieces/romanza');
    expect(calls[1]?.[1]).toMatchObject({ method: 'DELETE' });
  });

  it('detects expired sign-in from 401, opaque redirect, 302, or HTML sign-in page', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);

    respond(401, { error: 'unauthorized' });
    await expect(api.listPieces()).rejects.toBeInstanceOf(AuthExpiredError);
    expect(saves.getSnapshot().authExpired).toBe(true);

    respond(200, [piece]);
    await api.listPieces();
    expect(saves.getSnapshot().authExpired).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          type: 'opaqueredirect',
          status: 0,
          ok: false,
          redirected: false,
          url: '',
          headers: new Headers(),
        } as unknown as Response),
      ),
    );
    await expect(api.syncStatus()).rejects.toBeInstanceOf(AuthExpiredError);
    expect(saves.getSnapshot().authExpired).toBe(true);

    respond(200, [piece]);
    await api.listPieces();
    expect(saves.getSnapshot().authExpired).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: 'https://accounts.google.com/' },
          }),
        ),
      ),
    );
    await expect(api.listPieces()).rejects.toBeInstanceOf(AuthExpiredError);

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response('<!doctype html><a href="/oauth2/start">Sign in</a>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
        ),
      ),
    );
    await expect(api.listPieces()).rejects.toBeInstanceOf(AuthExpiredError);
    await expect(api.findMusic('https://example.com/a.mscz')).rejects.toBeInstanceOf(
      AuthExpiredError,
    );
  });
});
