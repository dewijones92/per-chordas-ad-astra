import { BookmarkMark, emptyResume, versionOf } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ChangedApiError } from '../src/api/errors.ts';
import { createStaticApi, staticStorage } from '../src/storage/static-backend.ts';
import { saves } from '../src/sync/saves.ts';

const SIMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`;

describe('static backend', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    const api = createStaticApi();
    for (const p of await api.listPieces()) {
      await api.deletePiece(p.id);
    }
  });

  it('adds and removes bookmarks one at a time', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Prelude' });
    const pdf = new File([new TextEncoder().encode('%PDF-1.4\nbody')], 'prelude.pdf', {
      type: 'application/pdf',
    });
    const score = await api.uploadScore(created.id, pdf);
    const mark = (id: string, name: string) =>
      BookmarkMark.parse({ id, name, score: score.file, page: 1, y: 5 });
    await api.addBookmark(created.id, mark('a', 'Intro'));
    const two = await api.addBookmark(created.id, mark('b', 'Coda'));
    expect(two.bookmarks.map((b) => b.id)).toEqual(['a', 'b']);
    const left = await api.deleteBookmark(created.id, 'a');
    expect(left.bookmarks.map((b) => b.id)).toEqual(['b']);
    expect((await api.getPiece(created.id)).bookmarks.map((b) => b.id)).toEqual(['b']);
  });

  it('refuses a save made from an older version, hands over the stored one, and does not call it a failed save', async () => {
    const api = createStaticApi();
    const { id } = await api.createPiece({ title: 'Two tabs' });
    await staticStorage.getRepo().updatePiece(id, { notes: 'from the other tab' });

    const stale = api.patchPiece(id, { notes: 'mine', basedOn: { notes: [versionOf('')] } });
    await expect(stale).rejects.toBeInstanceOf(ChangedApiError);
    await expect(stale).rejects.toMatchObject({
      status: 409,
      current: { notes: 'from the other tab' },
    });
    expect(saves.getSnapshot().lastError).toBeNull();
    expect((await api.getPiece(id)).notes).toBe('from the other tab');

    const gig = { setlists: [{ id: 'gig', name: 'Gig', pieceIds: [id] }] };
    await staticStorage.getRepo().putSetlists(gig);
    await expect(
      api.putSetlists({ setlists: [] }, [versionOf({ setlists: [] })]),
    ).rejects.toMatchObject({ current: gig });
    expect(await api.putSetlists({ setlists: [] }, [versionOf(gig)])).toEqual({ setlists: [] });
  });

  it('saves the bars of one page at a time, clears them, and forgets them with the score', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Bars' });
    const pdf = (name: string) =>
      new File([new TextEncoder().encode('%PDF-1.4\nbody')], name, { type: 'application/pdf' });
    const one = await api.uploadScore(created.id, pdf('one.pdf'));
    const two = await api.uploadScore(created.id, pdf('two.pdf'));

    await api.putPageBars(created.id, one.file, 1, 4);
    const both = await api.putPageBars(created.id, two.file, 2, 8);
    expect(both.pageBars).toEqual({ [one.file]: { '1': 4 }, [two.file]: { '2': 8 } });

    const cleared = await api.putPageBars(created.id, one.file, 1, null);
    expect(cleared.pageBars).toEqual({ [two.file]: { '2': 8 } });
    await expect(api.putPageBars(created.id, 'missing.pdf', 1, 8)).rejects.toThrow();

    const left = await api.removeFile(created.id, two.file);
    expect('pageBars' in left).toBe(false);
    expect('pageBars' in (await api.getPiece(created.id))).toBe(false);
  });

  it('refuses a track that is not audio and keeps nothing of it', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Jam' });
    const page = new File([new TextEncoder().encode('<html>not audio</html>')], 'backing.mp3', {
      type: 'audio/mpeg',
    });
    await expect(api.uploadTrack(created.id, page)).rejects.toThrow(/not an MP3/);
    expect((await api.getPiece(created.id)).tracks).toEqual([]);
  });

  it('saves and removes loops one at a time', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Jam' });
    const wav = new File(
      [new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, 0, 0, 0, 0])],
      'backing.wav',
      { type: 'audio/wav' },
    );
    const track = await api.uploadTrack(created.id, wav);
    const loop = (id: string, name: string) => ({ id, name, startSec: 2, endSec: 4, rate: 1 });
    await api.putLoop(created.id, track.file, loop('a', 'Intro'));
    const two = await api.putLoop(created.id, track.file, loop('b', 'Coda'));
    expect(two.tracks[track.file]?.map((l) => l.id)).toEqual(['a', 'b']);
    const left = await api.deleteLoop(created.id, track.file, 'a');
    expect(left.tracks[track.file]?.map((l) => l.id)).toEqual(['b']);
    expect((await api.getLoops(created.id)).tracks[track.file]?.map((l) => l.id)).toEqual(['b']);
  });

  it('adds and removes one piece on a setlist at a time', async () => {
    const api = createStaticApi();
    const alpha = await api.createPiece({ title: 'Alpha' });
    const beta = await api.createPiece({ title: 'Beta' });
    await api.putSetlists({ setlists: [{ id: 'warm', name: 'Warm-ups', pieceIds: [alpha.id] }] });
    const two = await api.addToSetlist('warm', beta.id);
    expect(two.setlists[0]?.pieceIds).toEqual([alpha.id, beta.id]);
    const left = await api.removeFromSetlist('warm', alpha.id);
    expect(left.setlists[0]?.pieceIds).toEqual([beta.id]);
    expect((await api.getSetlists()).setlists[0]?.pieceIds).toEqual([beta.id]);
  });

  it('forgets the resume state of a deleted piece, and keeps that of the others', async () => {
    const api = createStaticApi();
    const gone = await api.createPiece({ title: 'Gone' });
    const kept = await api.createPiece({ title: 'Kept' });
    const stamp = { at: 50 };
    await staticStorage.mergeResumeState({
      ...emptyResume(),
      lastPath: { path: `/piece/${gone.id}`, at: 50 },
      opened: { [gone.id]: stamp, [kept.id]: stamp },
      bitsTried: { [`${gone.id}/a.mscz/b1`]: stamp, [`${kept.id}/a.mscz/b1`]: stamp },
    });

    await api.deletePiece(gone.id);

    const resume = await staticStorage.getResume();
    expect(Object.keys(resume.opened)).toEqual([kept.id]);
    expect(Object.keys(resume.bitsTried)).toEqual([`${kept.id}/a.mscz/b1`]);
    expect(resume.lastPath).toBeNull();
  });

  it('does not take a deleted piece’s place back from a browser tab that still holds it', async () => {
    const api = createStaticApi();
    const gone = await api.createPiece({ title: 'Gone' });
    const old = { ...emptyResume(), opened: { [gone.id]: { at: Date.now() - 60_000 } } };
    await staticStorage.mergeResumeState(old);
    await api.deletePiece(gone.id);

    expect((await api.createPiece({ title: 'Gone' })).id).toBe(gone.id);
    expect((await staticStorage.mergeResumeState(old)).opened).toEqual({});

    const later = { ...emptyResume(), opened: { [gone.id]: { at: Date.now() + 1000 } } };
    expect(Object.keys((await staticStorage.mergeResumeState(later)).opened)).toEqual([gone.id]);
  });

  it('forgets a dead piece on request, and refuses to for one that still exists', async () => {
    const api = createStaticApi();
    const live = await api.createPiece({ title: 'Live' });
    const stamp = { at: 60 };
    await staticStorage.mergeResumeState({
      ...emptyResume(),
      opened: { [live.id]: stamp, 'long-gone': stamp },
    });

    await expect(api.forgetResumePiece(live.id)).rejects.toBeInstanceOf(ApiError);
    expect(Object.keys((await staticStorage.getResume()).opened).sort()).toEqual(
      [live.id, 'long-gone'].sort(),
    );

    await api.forgetResumePiece('long-gone');
    expect(Object.keys((await staticStorage.getResume()).opened)).toEqual([live.id]);
  });

  it('implements the full ApiClient contract locally without a server', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Nocturne', artist: 'Chopin', tags: ['piano'] });
    expect(created.id).toBe('nocturne');

    const patched = await api.patchPiece(created.id, { pinned: true, targetBpm: 96 });
    expect(patched.pinned).toBe(true);

    const pdf = new File([new TextEncoder().encode('%PDF-1.4\nbody')], 'nocturne.pdf', {
      type: 'application/pdf',
    });
    const score = await api.uploadScore(created.id, pdf);
    expect(score.file).toBe('nocturne.pdf');

    const xml = new File([SIMPLE_XML], 'nocturne.musicxml', { type: 'application/xml' });
    const music = await api.uploadMusic(created.id, xml);
    expect(music.file).toBe('nocturne.musicxml');

    const bytes = await api.readFile(created.id, music.file);
    expect(new TextDecoder().decode(bytes)).toContain('<score-partwise');

    const turned = await api.turnPage(created.id, score.file, 1, 90);
    expect(turned.turns?.['1']).toBe(90);

    await api.addBookmark(
      created.id,
      BookmarkMark.parse({ id: 'bm1', name: 'Bars 5-8', score: score.file, page: 1, y: 40 }),
    );
    const aiming = await api.putBookmarkTarget(created.id, 'bm1', 90);
    expect(aiming.bookmarks[0]?.targetBpm).toBe(90);
    const managed = await api.putBookmarkBest(created.id, 'bm1', 60);
    expect(managed.bookmarks[0]?.bestBpm).toBe(60);
    expect((await api.getToday()).pieces[0]?.spots).toEqual([
      { file: score.file, id: 'bm1', name: 'Bars 5-8', page: 1, targetBpm: 90, bestBpm: 60 },
    ]);

    const finger = await api.putFinger(created.id, music.file, {
      note: 's0m1t0p60',
      finger: '1',
      label: 'C4 in bar 1',
    });
    expect(finger.notes['s0m1t0p60']).toBe('1');

    expect(await api.getHands(created.id)).toEqual({ files: {} });
    const moved = await api.putHands(created.id, music.file, {
      notes: [
        { note: 's0m1t0p60', hand: 'left' },
        { note: 's0m1t0p64', hand: 'left' },
      ],
      label: 'C4 in bar 2 and 1 more',
    });
    expect(moved.notes).toEqual({ s0m1t0p60: 'left', s0m1t0p64: 'left' });
    const cleared = await api.putHands(created.id, music.file, {
      notes: [{ note: 's0m1t0p60', hand: null }],
      label: 'C4 in bar 2',
    });
    expect(cleared.notes).toEqual({ s0m1t0p64: 'left' });
    expect((await api.getHands(created.id)).files[music.file]).toEqual({ s0m1t0p64: 'left' });

    const bits = await api.putHardBits(created.id, music.file, [
      { id: 'hb1', name: 'Trill', from: 0, to: 1, fromBar: 1, toBar: 1, bestSpeed: 0.7 },
    ]);
    expect(bits.files[music.file]).toHaveLength(1);
    const faster = await api.putHardBitBest(created.id, music.file, 'hb1', 0.9);
    expect(faster.files[music.file]?.[0]?.bestSpeed).toBe(0.9);
    const both = await api.putHardBits(created.id, music.file, [
      { id: 'hb2', name: 'Coda', from: 2, to: 3, fromBar: 2, toBar: 2, bestSpeed: 0 },
    ]);
    expect(both.files[music.file]?.map((b) => b.id)).toEqual(['hb1', 'hb2']);
    const forgotten = await api.removeHardBit(created.id, music.file, 'hb1');
    expect(forgotten.files[music.file]?.map((b) => b.id)).toEqual(['hb2']);

    const settings = await api.putMetronome({
      at: Date.now(),
      settings: {
        bpm: 100,
        beatsPerBar: 4,
        subdivision: 1,
        accentFirstBeat: true,
        sound: 'click',
        groove: 'rock',
        gap: { enabled: false, play: 2, mute: 2 },
        trainer: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 140 },
      },
    });
    expect(settings?.metronome.bpm).toBe(100);

    const lists = await api.putSetlists({
      setlists: [{ id: 's1', name: 'Recital', pieceIds: [created.id] }],
    });
    expect(lists.setlists).toHaveLength(1);

    const session = await api.addSession({
      pieceId: created.id,
      startedAt: '2026-12-02T11:00:00.000Z',
      durationSec: 300,
      bpm: 84,
      note: 'steady',
    });
    expect(session.bpm).toBe(84);

    const today = await api.getToday();
    expect(today.pieces).toHaveLength(1);
    expect(today.pieces[0]?.bestBpm).toBe(84);

    const resume = await staticStorage.mergeResumeState({
      ...emptyResume(),
      lastPath: { path: `/piece/${created.id}`, at: 5000 },
    });
    expect(resume.lastPath?.path).toBe(`/piece/${created.id}`);
    expect((await staticStorage.getResume()).lastPath?.path).toBe(`/piece/${created.id}`);

    const health = await api.health();
    expect(health.ok).toBe(true);
    expect(health.version).toBe('static');
    expect(health.sync.phase).toBe('clean');
    expect((await api.syncStatus()).phase).toBe('clean');
    expect((await api.flush('test')).phase).toBe('clean');

    await expect(api.getPiece('does-not-exist')).rejects.toBeInstanceOf(ApiError);
  });

  it('keeps a best speed for each hand of a hard bit, and a save with no hand is the hands-together best', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Hands' });
    const xml = new File([SIMPLE_XML], 'hands.musicxml', { type: 'application/xml' });
    const music = await api.uploadMusic(created.id, xml);
    await api.putHardBits(created.id, music.file, [
      { id: 'hb1', name: 'Trill', from: 0, to: 1, fromBar: 1, toBar: 1, bestSpeed: 0 },
    ]);
    const right = await api.putHardBitBest(created.id, music.file, 'hb1', 0.8, 'right');
    expect(right.files[music.file]?.[0]).toMatchObject({ bestSpeed: 0, bestHand: { right: 0.8 } });
    const slower = await api.putHardBitBest(created.id, music.file, 'hb1', 0.7, 'right');
    expect(slower.files[music.file]?.[0]?.bestHand).toEqual({ right: 0.8 });
    const left = await api.putHardBitBest(created.id, music.file, 'hb1', 0.6, 'left');
    expect(left.files[music.file]?.[0]?.bestHand).toEqual({ right: 0.8, left: 0.6 });
    const both = await api.putHardBitBest(created.id, music.file, 'hb1', 0.5);
    expect(both.files[music.file]?.[0]).toMatchObject({
      bestSpeed: 0.5,
      bestHand: { right: 0.8, left: 0.6 },
    });
  });

  it('keeps the first cold try of a day on a hard bit and replaces it only on a later day', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'Cold' });
    const xml = new File([SIMPLE_XML], 'cold.musicxml', { type: 'application/xml' });
    const music = await api.uploadMusic(created.id, xml);
    await api.putHardBits(created.id, music.file, [
      { id: 'hb1', name: 'Trill', from: 0, to: 1, fromBar: 1, toBar: 1, bestSpeed: 0 },
    ]);
    const day = (date: string, speed: number) => ({
      day: date,
      at: `${date}T09:30:00.000Z`,
      speed,
      hand: 'both' as const,
    });
    const first = await api.putHardBitCold(created.id, music.file, 'hb1', day('2026-12-09', 0.6));
    expect(first.files[music.file]?.[0]?.cold).toEqual(day('2026-12-09', 0.6));
    const same = await api.putHardBitCold(created.id, music.file, 'hb1', day('2026-12-09', 0.9));
    expect(same.files[music.file]?.[0]?.cold?.speed).toBe(0.6);
    const next = await api.putHardBitCold(created.id, music.file, 'hb1', day('2026-12-10', 0.7));
    expect(next.files[music.file]?.[0]?.cold).toEqual(day('2026-12-10', 0.7));
  });

  it('logs a line for each new best of a hard spot and a hard bit, and lists them without any session', async () => {
    const api = createStaticApi();
    const created = await api.createPiece({ title: 'History' });
    const pdf = new File([new TextEncoder().encode('%PDF-1.4\nbody')], 'history.pdf', {
      type: 'application/pdf',
    });
    const score = await api.uploadScore(created.id, pdf);
    await api.addBookmark(
      created.id,
      BookmarkMark.parse({ id: 'm1', name: 'Bars 1-4', score: score.file, page: 1, y: 5 }),
    );
    await api.putBookmarkTarget(created.id, 'm1', 100);
    await api.putBookmarkBest(created.id, 'm1', 60);
    await api.putBookmarkBest(created.id, 'm1', 50);
    await api.putBookmarkBest(created.id, 'm1', 80);
    const xml = new File([SIMPLE_XML], 'history.musicxml', { type: 'application/xml' });
    const music = await api.uploadMusic(created.id, xml);
    await api.putHardBits(created.id, music.file, [
      { id: 'hb1', name: 'Trill', from: 0, to: 1, fromBar: 1, toBar: 1, bestSpeed: 0 },
    ]);
    await api.putHardBitBest(created.id, music.file, 'hb1', 0.7);

    const marks = await api.listBests(created.id);

    expect(marks.map((m) => [m.key.split('/').slice(1).join('/'), m.bpm, m.speed])).toEqual([
      [`${score.file}/m1`, 60, undefined],
      [`${score.file}/m1`, 80, undefined],
      [`${music.file}/hb1`, undefined, 0.7],
    ]);
    expect(await api.listSessions(created.id)).toEqual([]);
  });

  it('flushing on a page hide leaves the storage version alone, so the app is not remounted', async () => {
    const api = createStaticApi();
    const listener = vi.fn();
    const unsubscribe = staticStorage.subscribe(listener);
    const before = staticStorage.getSnapshot().version;
    const kept = await api.flush('page-hidden', true);
    const plain = await api.flush('page-hidden');
    unsubscribe();
    expect([kept.phase, plain.phase]).toEqual(['clean', 'clean']);
    expect(staticStorage.getSnapshot().version).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('refreshing on purpose still bumps the storage version', () => {
    const before = staticStorage.getSnapshot().version;
    staticStorage.refresh();
    expect(staticStorage.getSnapshot().version).toBe(before + 1);
  });

  it('searches Wikimedia Commons and imports a score directly in the browser', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('commons.wikimedia.org')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              query: {
                pages: [
                  {
                    title: 'File:Gymnopedie_No_1.pdf',
                    index: 1,
                    imageinfo: [
                      {
                        size: 1024,
                        pagecount: 3,
                        url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Gymnopedie_No_1.pdf',
                        descriptionurl:
                          'https://commons.wikimedia.org/wiki/File:Gymnopedie_No_1.pdf',
                        mime: 'application/pdf',
                        extmetadata: {
                          LicenseShortName: { value: 'Public domain' },
                        },
                      },
                    ],
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(new TextEncoder().encode('%PDF-1.4\nsatie'), { status: 200 }),
      );
    });

    const api = createStaticApi();
    const search = await api.findScores('satie');
    expect(fetchSpy).toHaveBeenCalled();
    expect(search.results).toHaveLength(1);
    const first = search.results[0];
    expect(first?.title).toBe('Gymnopedie No 1');

    if (first) {
      const imported = await api.importFound(first);
      expect(imported.piece.scores).toHaveLength(1);
      expect(imported.skipped).toHaveLength(0);
    }
  });
});
