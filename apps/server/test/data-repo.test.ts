import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makeMidi, makeMusicXml, makePdf, PIANO_WALTZ } from '@pcaa/fixtures';
import { diffAnnotations, emptyAnnotations, FileName, Slug, type Annotations } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changedPages, DataRepo, RejectedError } from '../src/store/data-repo.ts';
import { NotFoundError } from '../src/store/files.ts';
import { personOf, pieceFor } from '../src/person.ts';
import { silentLog, tempDir } from './helpers.ts';

class RecordingChanges {
  readonly descriptions: string[] = [];
  markDirty(description: string): void {
    this.descriptions.push(description);
  }
}

const pdf = makePdf(['Exercise 1', 'Exercise 2']);
const slug = (s: string) => Slug.parse(s);
const mp3 = () => new Blob([new TextEncoder().encode('ID3'), new Uint8Array(13)]);
const file = (s: string) => FileName.parse(s);
const changesTo = (doc: Annotations) => diffAnnotations(emptyAnnotations(), doc);

describe('DataRepo', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({
      dir,
      changes,
      log: silentLog,
      now: () => new Date('2026-10-07T12:00:00.000Z'),
    });
  });
  afterEach(async () => cleanup());

  it('creates pieces with unique slugs and describes each change', async () => {
    const a = await repo.createPiece({ title: 'Blackbird', tags: ['beatles'] });
    const b = await repo.createPiece({ title: 'Blackbird' });
    expect(a.id).toBe('blackbird');
    expect(b.id).toBe('blackbird-2');
    expect(a).toMatchObject({ artist: '', notes: '', targetBpm: null, scores: [] });
    expect(changes.descriptions).toEqual(["Add piece 'Blackbird'", "Add piece 'Blackbird'"]);
    expect((await repo.listPieces()).map((p) => p.id)).toEqual(['blackbird', 'blackbird-2']);
  });

  it('rejects a title that is blank', async () => {
    await expect(repo.createPiece({ title: '   ' })).rejects.toThrow();
  });

  it('stores a PDF score and refuses things that are not PDFs', async () => {
    const piece = await repo.createPiece({ title: 'Étude No. 1' });
    expect(piece.id).toBe('etude-no-1');
    const ref = await repo.addScore(piece.id, 'Carcassi Op.60 No.1.pdf', new Blob([pdf]));
    expect(ref).toEqual({ file: 'carcassi-op-60-no-1.pdf', name: 'Carcassi Op.60 No.1' });
    expect(await readFile(await repo.filePath(piece.id, ref.file))).toEqual(Buffer.from(pdf));
    await expect(
      repo.addScore(piece.id, 'notes.pdf', new Blob([new TextEncoder().encode('hello')])),
    ).rejects.toBeInstanceOf(RejectedError);
  });

  it('refuses audio of an unsupported type or over the size cap', async () => {
    const piece = await repo.createPiece({ title: 'Loop' });
    await expect(
      repo.addTrack(piece.id, 'song.exe', new Blob([new Uint8Array(4)])),
    ).rejects.toThrow(/Audio must be/);
    await expect(
      repo.addTrack(piece.id, 'big.mp3', new Blob([new Uint8Array(51 * 1024 * 1024)])),
    ).rejects.toThrow(/over 50 MB/);
  });

  it('refuses a track whose bytes are not the audio its name says, and keeps nothing of it', async () => {
    const piece = await repo.createPiece({ title: 'Loop' });
    const text = () => new Blob([new TextEncoder().encode('This is a text file, not audio.')]);
    const refused = (n: string, b: Blob) => expect(repo.addTrack(piece.id, n, b)).rejects;
    await refused('song.mp3', text()).toThrow(/not an MP3/);
    await refused('song.wav', mp3()).toThrow(/not a WAV/);
    await refused('song.ogg', mp3()).toThrow(/not an Ogg/);
    await refused('song.flac', mp3()).toThrow(/not a FLAC/);
    await refused('song.m4a', mp3()).toThrow(/not an M4A/);
    await refused('song.mp3', new Blob([])).toThrow(/not an MP3/);
    await refused('song.mp3', new Blob([new Uint8Array(16)])).toBeInstanceOf(RejectedError);
    expect((await repo.getPiece(piece.id)).tracks).toEqual([]);
    expect(changes.descriptions.filter((d) => d.includes('song'))).toEqual([]);
  });

  it('takes each audio type when its bytes are right', async () => {
    const piece = await repo.createPiece({ title: 'Loop' });
    const text = (head: string) => new Blob([new TextEncoder().encode(head), new Uint8Array(12)]);
    const frame = new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x00]), new Uint8Array(12)]);
    const taken = [
      await repo.addTrack(piece.id, 'tagged.mp3', mp3()),
      await repo.addTrack(piece.id, 'bare.mp3', frame),
      await repo.addTrack(piece.id, 'tone.wav', text('RIFF\0\0\0\0WAVE')),
      await repo.addTrack(piece.id, 'voice.ogg', text('OggS')),
      await repo.addTrack(piece.id, 'lossless.flac', text('fLaC')),
      await repo.addTrack(piece.id, 'phone.m4a', text('\0\0\0\x20ftyp')),
    ];
    expect(taken.map((t) => t.file)).toEqual([
      'tagged.mp3',
      'bare.mp3',
      'tone.wav',
      'voice.ogg',
      'lossless.flac',
      'phone.m4a',
    ]);
  });

  it('only lets a patch rename or reorder files, never invent them', async () => {
    const piece = await repo.createPiece({ title: 'Tune' });
    const ref = await repo.addScore(piece.id, 'tune.pdf', new Blob([pdf]));
    const renamed = await repo.updatePiece(piece.id, { scores: [{ ...ref, name: 'Lead sheet' }] });
    expect(renamed.scores[0]?.name).toBe('Lead sheet');
    await expect(
      repo.updatePiece(piece.id, { scores: [{ file: 'ghost.pdf', name: 'Ghost' }] }),
    ).rejects.toBeInstanceOf(RejectedError);
  });

  it('saves annotations, describing the pages that changed, and skips no-op saves', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    const doc: Annotations = {
      version: 1,
      pages: {
        '2': [{ kind: 'stamp', id: 's1', colour: '#ff0000', glyph: '1', x: 10, y: 20, size: 18 }],
      },
    };
    await repo.changeAnnotations(piece.id, ref.file, changesTo(doc));
    await repo.changeAnnotations(piece.id, ref.file, changesTo(doc));
    expect(changes.descriptions.at(-1)).toBe("Annotate 'Air' (air.pdf p.2)");
    expect(changes.descriptions.filter((d) => d.startsWith('Annotate'))).toHaveLength(1);
    expect(await repo.getAnnotations(piece.id, ref.file)).toEqual(doc);
  });

  it('saves drawings on a music file by bar, and drops them with the file', async () => {
    const piece = await repo.createPiece({ title: 'Vals' });
    const xml = makeMusicXml(PIANO_WALTZ);
    const ref = await repo.addMusic(piece.id, 'vals.musicxml', new Blob([xml]));
    const doc: Annotations = {
      version: 1,
      pages: {
        '3': [{ kind: 'stamp', id: 's1', colour: '#ff0000', glyph: '2', x: 4, y: -10, size: 50 }],
      },
    };
    await repo.changeAnnotations(piece.id, ref.file, changesTo(doc));
    expect(changes.descriptions.at(-1)).toBe("Annotate 'Vals' (vals.musicxml bar 3)");
    expect(await repo.getAnnotations(piece.id, ref.file)).toEqual(doc);
    await repo.removeFile(piece.id, ref.file);
    await repo.addMusic(piece.id, 'vals.musicxml', new Blob([xml]));
    expect((await repo.getAnnotations(piece.id, ref.file)).pages).toEqual({});
  });

  it('keeps drawings on the falling notes apart from the notation, names the bar, and drops them with the file', async () => {
    const piece = await repo.createPiece({ title: 'Vals' });
    const xml = makeMusicXml(PIANO_WALTZ);
    const ref = await repo.addMusic(piece.id, 'vals.musicxml', new Blob([xml]));
    const notation: Annotations = {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 'n1', colour: '#ff0000', glyph: '2', x: 4, y: -10, size: 50 }],
      },
    };
    const falling: Annotations = {
      version: 1,
      pages: {
        '3': [
          { kind: 'stamp', id: 'f1', colour: '#0000ff', glyph: '1', x: 64.5, y: 0.25, size: 21 },
        ],
      },
    };
    expect(await repo.getFallingDrawings(piece.id, ref.file)).toEqual(emptyAnnotations());
    await repo.changeAnnotations(piece.id, ref.file, changesTo(notation));
    await repo.changeFallingDrawings(piece.id, ref.file, changesTo(falling));
    await repo.changeFallingDrawings(piece.id, ref.file, changesTo(falling));
    expect(changes.descriptions.at(-1)).toBe(
      "Draw on the falling notes in 'Vals' (vals.musicxml bar 3)",
    );
    expect(changes.descriptions.filter((d) => d.startsWith('Draw on the falling'))).toHaveLength(1);
    expect(await repo.getFallingDrawings(piece.id, ref.file)).toEqual(falling);
    expect(await repo.getAnnotations(piece.id, ref.file)).toEqual(notation);
    expect(await readdir(join(dir, 'pieces', piece.id, 'annotations'))).toEqual([
      'vals.musicxml.falling.json',
      'vals.musicxml.json',
    ]);
    await repo.removeFile(piece.id, ref.file);
    await repo.addMusic(piece.id, 'vals.musicxml', new Blob([xml]));
    expect((await repo.getFallingDrawings(piece.id, ref.file)).pages).toEqual({});
  });

  it('only music has falling notes to draw on', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    await expect(repo.getFallingDrawings(piece.id, ref.file)).rejects.toBeInstanceOf(RejectedError);
    await expect(
      repo.changeFallingDrawings(piece.id, ref.file, changesTo(emptyAnnotations())),
    ).rejects.toBeInstanceOf(RejectedError);
  });

  it('imports PDF marks once, beneath drawings already made, and keeps the marker on later saves', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    const mine = {
      kind: 'stamp',
      id: 'mine',
      colour: '#ff0000',
      glyph: '1',
      x: 10,
      y: 20,
      size: 18,
    } as const;
    await repo.changeAnnotations(
      piece.id,
      ref.file,
      changesTo({ version: 1, pages: { '1': [mine] } }),
    );
    const ink = {
      kind: 'ink',
      id: 'pdf1',
      colour: '#ff2600',
      fillRule: 'nonzero',
      paths: [
        [
          [1, 1],
          [5, 1],
          [5, 5],
        ],
      ],
    } as const;
    const request = {
      version: 1,
      pages: { '1': [ink], '2': [{ ...ink, id: 'pdf2' }] },
      converted: 2,
      hidePdfAnnotations: true,
      skipped: [],
    };

    const imported = await repo.importPdfMarks(piece.id, ref.file, request);
    expect(imported.pages['1']?.map((i) => i.id)).toEqual(['pdf1', 'mine']);
    expect(imported.pages['2']?.map((i) => i.id)).toEqual(['pdf2']);
    expect(imported.pdfImport).toEqual({
      version: 1,
      at: '2026-10-07T12:00:00.000Z',
      converted: 2,
      hidePdfAnnotations: true,
      skipped: [],
    });
    expect(changes.descriptions.at(-1)).toBe("Import 2 PDF marks into 'Air' (air.pdf)");

    const again = await repo.importPdfMarks(piece.id, ref.file, {
      ...request,
      pages: { '1': [{ ...ink, id: 'pdf3' }] },
    });
    expect(again).toEqual(imported);
    expect(changes.descriptions.filter((d) => d.startsWith('Import'))).toHaveLength(1);

    await repo.changeAnnotations(
      piece.id,
      ref.file,
      diffAnnotations(await repo.getAnnotations(piece.id, ref.file), {
        version: 1,
        pages: { '1': [mine] },
      }),
    );
    const saved = await repo.getAnnotations(piece.id, ref.file);
    expect(saved.pages['1']?.map((i) => i.id)).toEqual(['mine']);
    expect(saved.pdfImport).toEqual(imported.pdfImport);
  });

  it('records a PDF with nothing to import so it is never scanned again', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    const doc = await repo.importPdfMarks(piece.id, ref.file, {
      version: 1,
      pages: {},
      converted: 0,
      hidePdfAnnotations: false,
      skipped: ['Text (page 1)'],
    });
    expect(doc.pages).toEqual({});
    expect(doc.pdfImport?.skipped).toEqual(['Text (page 1)']);
    expect(changes.descriptions.at(-1)).toBe(
      "Check 'Air' (air.pdf) for PDF marks: left as they are (Text (page 1))",
    );
  });

  it('refuses to hide the PDF marks without importing any', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    await expect(
      repo.importPdfMarks(piece.id, ref.file, {
        version: 1,
        pages: {},
        converted: 0,
        hidePdfAnnotations: true,
        skipped: [],
      }),
    ).rejects.toBeInstanceOf(RejectedError);
  });

  it('returns empty annotations for a score nobody has drawn on', async () => {
    const piece = await repo.createPiece({ title: 'Blank' });
    const ref = await repo.addScore(piece.id, 'blank.pdf', new Blob([pdf]));
    expect(await repo.getAnnotations(piece.id, ref.file)).toEqual(emptyAnnotations());
  });

  it('removing a score also removes its annotations and bookmarks', async () => {
    const piece = await repo.createPiece({ title: 'Gone' });
    const ref = await repo.addScore(piece.id, 'gone.pdf', new Blob([pdf]));
    await repo.putBookmark(piece.id, {
      id: 'b1',
      name: 'Bridge',
      score: ref.file,
      page: 2,
      y: 100,
    });
    await repo.changeAnnotations(
      piece.id,
      ref.file,
      changesTo({
        version: 1,
        pages: {
          '1': [{ kind: 'text', id: 't', colour: '#000000', x: 1, y: 2, text: 'hi', size: 12 }],
        },
      }),
    );
    const after = await repo.removeFile(piece.id, ref.file);
    expect(after.scores).toEqual([]);
    expect(after.bookmarks).toEqual([]);
    await expect(repo.getAnnotations(piece.id, ref.file)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('validates loops against the piece’s tracks', async () => {
    const piece = await repo.createPiece({ title: 'Jam' });
    const track = await repo.addTrack(piece.id, 'Backing.mp3', mp3());
    const loop = { id: 'l1', name: 'Solo', startSec: 10, endSec: 20, rate: 0.75 };
    await repo.putLoop(piece.id, track.file, loop);
    expect((await repo.getLoops(piece.id)).tracks[track.file]).toEqual([loop]);
    await expect(repo.putLoop(piece.id, file('other.mp3'), loop)).rejects.toThrow(/Unknown track/);
    await expect(repo.putLoop(piece.id, track.file, { ...loop, endSec: 5 })).rejects.toThrow(
      /end after it starts/,
    );
    await expect(repo.putLoop(piece.id, track.file, [loop])).rejects.toThrow();
  });

  it('keeps setlists consistent with the pieces that exist', async () => {
    const a = await repo.createPiece({ title: 'A' });
    const b = await repo.createPiece({ title: 'B' });
    await repo.putSetlists({ setlists: [{ id: 's', name: 'Warm-ups', pieceIds: [b.id, a.id] }] });
    await expect(
      repo.putSetlists({ setlists: [{ id: 's', name: 'X', pieceIds: [slug('nope')] }] }),
    ).rejects.toThrow(/Unknown piece/);
    await repo.deletePiece(a.id);
    expect((await repo.getSetlists()).setlists[0]?.pieceIds).toEqual([b.id]);
    expect(changes.descriptions.at(-1)).toBe("Delete piece 'A'");
  });

  it('appends practice sessions to a monthly log and filters them by piece', async () => {
    const a = await repo.createPiece({ title: 'A' });
    const b = await repo.createPiece({ title: 'B' });
    await repo.addSession({
      pieceId: a.id,
      startedAt: '2026-09-30T20:00:00.000Z',
      durationSec: 600,
      bpm: 90,
      note: '',
    });
    await repo.addSession({
      pieceId: b.id,
      startedAt: '2026-10-01T08:00:00.000Z',
      durationSec: 59,
      bpm: null,
      note: 'slow',
    });
    expect(await readFile(join(dir, 'log/2026/09.jsonl'), 'utf8')).toContain('"durationSec":600');
    expect((await repo.listSessions()).map((s) => s.pieceId)).toEqual(['a', 'b']);
    expect(await repo.listSessions({ pieceId: b.id })).toHaveLength(1);
    expect(changes.descriptions.slice(-2)).toEqual([
      "Practise 'A' for 10 min at 90 bpm",
      "Practise 'B' for 1 min",
    ]);
  });

  it('skips a corrupt log line rather than failing the whole history', async () => {
    const a = await repo.createPiece({ title: 'A' });
    await repo.addSession({
      pieceId: a.id,
      startedAt: '2026-10-01T08:00:00.000Z',
      durationSec: 60,
      bpm: null,
      note: '',
    });
    await writeFile(join(dir, 'log/2026/10.jsonl'), '{"bogus":true}\n', { flag: 'a' });
    expect(await repo.listSessions()).toHaveLength(1);
  });

  it('refuses paths that escape the data directory', () => {
    expect(() => repo.path('..', 'etc', 'passwd')).toThrow(/outside the data directory/);
  });

  it('reports a missing piece as not found', async () => {
    await expect(repo.getPiece(slug('missing'))).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.filePath(slug('missing'), file('x.pdf'))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe('DataRepo review fixes', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('refuses a score whose name is not .pdf, and a track whose name is .pdf', async () => {
    const piece = await repo.createPiece({ title: 'Chart' });
    await expect(repo.addScore(piece.id, 'chart.mp3', new Blob([pdf]))).rejects.toThrow(/\.pdf/);
    await expect(repo.addTrack(piece.id, 'song.pdf', new Blob([pdf]))).rejects.toThrow(
      /Audio must be/,
    );
  });

  it('skips a corrupt log line instead of failing the whole history', async () => {
    const a = await repo.createPiece({ title: 'A' });
    await repo.addSession({
      pieceId: a.id,
      startedAt: '2026-10-01T08:00:00.000Z',
      durationSec: 60,
      bpm: null,
      note: '',
    });
    await writeFile(join(dir, 'log/2026/10.jsonl'), '{"truncated": tr', { flag: 'a' });
    await repo.addSession({
      pieceId: a.id,
      startedAt: '2026-10-02T08:00:00.000Z',
      durationSec: 90,
      bpm: null,
      note: '',
    });
    const sessions = await repo.listSessions();
    expect(sessions.map((s) => s.durationSec)).toEqual([60, 90]);
  });

  it('keeps an in-flight upload out of the git working tree', async () => {
    const piece = await repo.createPiece({ title: 'Temp' });
    let release: () => void = () => undefined;
    const paused = new Promise<void>((r) => {
      release = r;
    });
    let step = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        step += 1;
        if (step === 1) controller.enqueue(pdf);
        else if (step === 2) {
          await paused;
          controller.enqueue(new Uint8Array(10));
        } else controller.close();
      },
    });
    const upload = repo.addScore(piece.id, 'slow.pdf', stream);
    await new Promise((r) => setTimeout(r, 50));
    const during = (await readdir(dir, { recursive: true })).filter((f) => !f.startsWith('.state'));
    release();
    await upload;
    expect(during.filter((f) => /\.(tmp|upload)$/.test(f))).toEqual([]);
  });

  it('a save that arrives while a piece is being deleted does not resurrect it', async () => {
    const piece = await repo.createPiece({ title: 'Doomed' });
    const ref = await repo.addScore(piece.id, 'doomed.pdf', new Blob([pdf]));
    const doc: Annotations = {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 's', colour: '#000000', glyph: '1', x: 1, y: 1, size: 10 }],
      },
    };
    const results = await Promise.allSettled([
      repo.deletePiece(piece.id),
      repo.changeAnnotations(piece.id, ref.file, changesTo(doc)),
    ]);
    expect(results[0].status).toBe('fulfilled');
    await expect(readdir(join(dir, 'pieces'))).resolves.toEqual([]);
  });

  it('a setlist save racing a delete never keeps the deleted piece', async () => {
    for (let round = 0; round < 12; round++) {
      const a = await repo.createPiece({ title: `A ${String(round)}` });
      const b = await repo.createPiece({ title: `B ${String(round)}` });
      const save = () =>
        repo.putSetlists({ setlists: [{ id: 's', name: 'S', pieceIds: [a.id, b.id] }] });
      const del = () => repo.deletePiece(a.id);
      await Promise.allSettled(round % 2 === 0 ? [save(), del()] : [del(), save()]);
      const ids = (await repo.getSetlists()).setlists.flatMap((s) => s.pieceIds);
      expect(ids).not.toContain(a.id);
    }
  });

  it('saves and removes loops one at a time, by id, without touching other loops or tracks', async () => {
    const piece = await repo.createPiece({ title: 'Loops' });
    const t1 = await repo.addTrack(piece.id, 'one.mp3', mp3());
    const t2 = await repo.addTrack(piece.id, 'two.mp3', mp3());
    const loop = { id: 'l', name: 'L', startSec: 1, endSec: 2, rate: 1 };
    await repo.putLoop(piece.id, t1.file, loop);
    await repo.putLoop(piece.id, t2.file, { ...loop, id: 'm' });
    const two = await repo.putLoop(piece.id, t1.file, { ...loop, id: 'n', name: 'N' });
    expect(two.tracks[t1.file]?.map((l) => l.id)).toEqual(['l', 'n']);
    const renamed = await repo.putLoop(piece.id, t1.file, { ...loop, name: 'Renamed' });
    expect(renamed.tracks[t1.file]?.map((l) => l.name)).toEqual(['Renamed', 'N']);
    await repo.removeLoop(piece.id, t1.file, 'l');
    await repo.removeLoop(piece.id, t1.file, 'n');
    expect((await repo.getLoops(piece.id)).tracks).toEqual({ [t2.file]: [{ ...loop, id: 'm' }] });
    await expect(repo.putLoop(piece.id, file('gone.mp3'), loop)).rejects.toThrow(/Unknown track/);
  });

  it('keeps a loop another device saved when a stale device saves a different one, and does not bring back one that was removed', async () => {
    const piece = await repo.createPiece({ title: 'Loops' });
    const track = await repo.addTrack(piece.id, 'one.mp3', mp3());
    const mk = (id: string) => ({ id, name: id, startSec: 1, endSec: 2, rate: 1 });
    await repo.putLoop(piece.id, track.file, mk('a'));
    await repo.putLoop(piece.id, track.file, mk('b'));
    await repo.removeLoop(piece.id, track.file, 'a');
    await repo.putLoop(piece.id, track.file, mk('c'));
    expect((await repo.getLoops(piece.id)).tracks[track.file]?.map((l) => l.id)).toEqual([
      'b',
      'c',
    ]);
  });

  it('writes nothing for a loop that is already saved as it is, or already gone', async () => {
    const piece = await repo.createPiece({ title: 'Loops' });
    const track = await repo.addTrack(piece.id, 'one.mp3', mp3());
    const loop = { id: 'a', name: 'A', startSec: 1, endSec: 2, rate: 1 };
    await repo.putLoop(piece.id, track.file, loop);
    const writes = changes.descriptions.length;
    await repo.putLoop(piece.id, track.file, loop);
    await repo.removeLoop(piece.id, track.file, 'nope');
    await repo.removeLoop(piece.id, file('gone.mp3'), 'a');
    expect(changes.descriptions).toHaveLength(writes);
    await repo.putLoop(piece.id, track.file, { ...loop, name: 'B' });
    expect(changes.descriptions.at(-1)).toBe(`Save loop 'B' for 'Loops' (${track.file})`);
    await repo.removeLoop(piece.id, track.file, 'a');
    expect(changes.descriptions.at(-1)).toBe(`Remove loop 'B' from 'Loops' (${track.file})`);
  });
});

describe('changedPages', () => {
  it('finds pages added, removed or edited', () => {
    const stamp = {
      kind: 'stamp' as const,
      id: 's',
      colour: '#000000',
      glyph: '1' as const,
      x: 0,
      y: 0,
      size: 10,
    };
    const before: Annotations = { version: 1, pages: { '1': [stamp], '3': [stamp] } };
    const after: Annotations = {
      version: 1,
      pages: { '1': [stamp], '2': [stamp], '3': [{ ...stamp, x: 5 }] },
    };
    expect(changedPages(before, after)).toEqual([2, 3]);
    expect(changedPages(after, after)).toEqual([]);
  });
});

describe('DataRepo edited time and pins', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  let clock: Date;

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    clock = new Date('2026-10-07T12:00:00.000Z');
    repo = new DataRepo({ dir, changes, log: silentLog, now: () => clock });
  });
  afterEach(async () => cleanup());

  const later = (iso: string) => {
    clock = new Date(iso);
    return iso;
  };

  it('pinning is not an edit: it keeps updatedAt and says Pin or Unpin', async () => {
    const piece = await repo.createPiece({ title: 'Romanza' });
    later('2026-10-08T09:00:00.000Z');
    const pinned = await repo.updatePiece(piece.id, { pinned: true });
    expect(pinned.pinned).toBe(true);
    expect(pinned.updatedAt).toBe(piece.updatedAt);
    expect(changes.descriptions.at(-1)).toBe("Pin 'Romanza'");
    const unpinned = await repo.updatePiece(piece.id, { pinned: false });
    expect(unpinned.updatedAt).toBe(piece.updatedAt);
    expect(changes.descriptions.at(-1)).toBe("Unpin 'Romanza'");
  });

  it('a patch that pins and edits together is an edit', async () => {
    const piece = await repo.createPiece({ title: 'Romanza' });
    const at = later('2026-10-08T09:00:00.000Z');
    const next = await repo.updatePiece(piece.id, { pinned: true, notes: 'slow bars 9-12' });
    expect(next.updatedAt).toBe(at);
    expect(changes.descriptions.at(-1)).toBe("Edit 'Romanza'");
  });

  it('pieces written before pins existed read as unpinned', async () => {
    const piece = await repo.createPiece({ title: 'Old' });
    const path = repo.path('pieces', piece.id, 'piece.json');
    const { pinned: _pinned, ...legacy } = JSON.parse(await readFile(path, 'utf8')) as Record<
      string,
      unknown
    >;
    await writeFile(path, JSON.stringify(legacy));
    expect((await repo.getPiece(piece.id)).pinned).toBe(false);
  });

  it('saves a pasted link and a rating on their own, stamping the day and leaving every other field alone', async () => {
    const piece = await repo.createPiece({
      title: 'The Lonely Waltz',
      artist: 'Someone',
      tags: ['waltz'],
      notes: 'slowly',
      targetBpm: 90,
    });
    const ref = await repo.addScore(piece.id, 'lonely.pdf', new Blob([pdf]));
    later('2026-11-04T08:30:00.000Z');
    const next = await repo.updatePiece(piece.id, {
      source: {
        url: 'https://musescore.com/user/1/scores/2',
        rating: { stars: 4.8, ratings: 120, views: 15_000 },
      },
    });
    expect(next.source).toEqual({
      name: 'MuseScore',
      url: 'https://musescore.com/user/1/scores/2',
      licence: null,
      licenceUrl: null,
      rating: { stars: 4.8, ratings: 120, views: 15_000, notedOn: '2026-11-04' },
    });
    expect(next).toMatchObject({
      title: 'The Lonely Waltz',
      artist: 'Someone',
      tags: ['waltz'],
      notes: 'slowly',
      targetBpm: 90,
      scores: [ref],
      createdAt: piece.createdAt,
    });
    expect(changes.descriptions.at(-1)).toBe("Source for 'The Lonely Waltz': MuseScore ⭐ 4.8");
    expect((await repo.getPiece(piece.id)).source).toEqual(next.source);
  });

  it('keeps the day a rating was noted until its numbers change, and says so without stars', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const url = 'https://musescore.com/user/1/scores/2';
    later('2026-11-04T08:30:00.000Z');
    await repo.updatePiece(piece.id, {
      source: { url, rating: { stars: 4.8, ratings: 120, views: null } },
    });
    later('2026-11-09T08:30:00.000Z');
    const same = await repo.updatePiece(piece.id, {
      source: { url, rating: { stars: 4.8, ratings: 120, views: null } },
    });
    expect(same.source?.rating?.notedOn).toBe('2026-11-04');
    const changed = await repo.updatePiece(piece.id, {
      source: { url, rating: { stars: null, ratings: null, views: 9000 } },
    });
    expect(changed.source?.rating).toEqual({
      stars: null,
      ratings: null,
      views: 9000,
      notedOn: '2026-11-09',
    });
    expect(changes.descriptions.at(-1)).toBe("Source for 'Air': MuseScore");
  });

  it('keeps the licence Find a score recorded while the link stays, and a clear removes the source', async () => {
    const found = await repo.createPiece({
      title: 'Nocturne',
      source: {
        name: 'Mutopia Project',
        url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=582',
        licence: 'Public Domain',
        licenceUrl: 'https://creativecommons.org/licenses/publicdomain/',
      },
    });
    const rated = await repo.updatePiece(found.id, {
      source: {
        url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=582',
        rating: { stars: 5, ratings: null, views: null },
      },
    });
    expect(rated.source).toMatchObject({ licence: 'Public Domain', rating: { stars: 5 } });
    const cleared = await repo.updatePiece(found.id, { source: null });
    expect(cleared.source).toBeUndefined();
    expect(changes.descriptions.at(-1)).toBe("Remove the source of 'Nocturne'");
    expect(await readFile(repo.path('pieces', found.id, 'piece.json'), 'utf8')).not.toContain(
      'source',
    );
  });

  it('gives one file its own source, keeps the piece source, and a rename of the files never drops it', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const score = await repo.addScore(piece.id, 'gran-vals.pdf', new Blob([pdf]));
    const music = await repo.addMusic(
      piece.id,
      'gran-vals.musicxml',
      new Blob([makeMusicXml(PIANO_WALTZ)]),
    );
    await repo.updatePiece(piece.id, {
      source: { url: 'https://musescore.com/user/1/scores/2', rating: null },
    });
    later('2026-11-04T08:30:00.000Z');
    const next = await repo.updatePiece(piece.id, {
      fileSource: {
        file: score.file,
        source: {
          url: 'https://imslp.org/wiki/Gran_Vals',
          rating: { stars: 4.5, ratings: null, views: null },
        },
      },
    });
    expect(next.source?.name).toBe('MuseScore');
    expect(next.scores[0]?.source).toEqual({
      name: 'IMSLP',
      url: 'https://imslp.org/wiki/Gran_Vals',
      licence: null,
      licenceUrl: null,
      rating: { stars: 4.5, ratings: null, views: null, notedOn: '2026-11-04' },
    });
    expect(next.music[0]?.source).toBeUndefined();
    expect(changes.descriptions.at(-1)).toBe(
      "Source for 'Gran Vals' (gran-vals.pdf): IMSLP ⭐ 4.5",
    );

    const renamed = await repo.updatePiece(piece.id, {
      scores: [{ file: score.file, name: 'Renamed' }],
      music: [{ file: music.file, name: 'Tune', transpose: 0 }],
    });
    expect(renamed.scores[0]).toMatchObject({ name: 'Renamed', source: { name: 'IMSLP' } });

    const smuggled = await repo.updatePiece(piece.id, {
      music: [
        {
          file: music.file,
          name: 'Tune',
          transpose: 0,
          source: {
            name: 'Evil',
            url: 'https://example.com/',
            licence: null,
            licenceUrl: null,
            rating: null,
          },
        },
      ],
    });
    expect(smuggled.music[0]?.source).toBeUndefined();

    const cleared = await repo.updatePiece(piece.id, {
      fileSource: { file: score.file, source: null },
    });
    expect(cleared.scores[0]?.source).toBeUndefined();
    expect(cleared.source?.name).toBe('MuseScore');
    expect(changes.descriptions.at(-1)).toBe("Remove the source of 'Gran Vals' (gran-vals.pdf)");
  });

  it('refuses a source for a file the piece does not have', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    await expect(
      repo.updatePiece(piece.id, {
        fileSource: {
          file: file('nope.pdf'),
          source: { url: 'https://imslp.org/x', rating: null },
        },
      }),
    ).rejects.toThrow(/nope\.pdf/);
  });

  it('refuses a link that is not http or https, and an empty rating', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    await expect(
      repo.updatePiece(piece.id, { source: { url: 'javascript:alert(1)', rating: null } }),
    ).rejects.toThrow();
    await expect(
      repo.updatePiece(piece.id, {
        source: {
          url: 'https://musescore.com/x',
          rating: { stars: null, ratings: null, views: null },
        },
      }),
    ).rejects.toThrow();
    expect((await repo.getPiece(piece.id)).source).toBeUndefined();
  });

  it('drawing on a score marks the piece edited; a no-op save does not', async () => {
    const piece = await repo.createPiece({ title: 'Air' });
    const ref = await repo.addScore(piece.id, 'air.pdf', new Blob([pdf]));
    const doc: Annotations = {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 's1', colour: '#ff0000', glyph: '1', x: 10, y: 20, size: 18 }],
      },
    };
    const drawn = later('2026-10-09T10:00:00.000Z');
    await repo.changeAnnotations(piece.id, ref.file, changesTo(doc));
    expect((await repo.getPiece(piece.id)).updatedAt).toBe(drawn);
    later('2026-10-10T10:00:00.000Z');
    await repo.changeAnnotations(piece.id, ref.file, changesTo(doc));
    expect((await repo.getPiece(piece.id)).updatedAt).toBe(drawn);
  });

  it('saving loops marks the piece edited', async () => {
    const piece = await repo.createPiece({ title: 'Jam' });
    const track = await repo.addTrack(piece.id, 'Backing.mp3', mp3());
    const at = later('2026-10-09T11:00:00.000Z');
    await repo.putLoop(piece.id, track.file, {
      id: 'l1',
      name: 'Solo',
      startSec: 10,
      endSec: 20,
      rate: 0.75,
    });
    expect((await repo.getPiece(piece.id)).updatedAt).toBe(at);
  });

  it('importing PDF marks marks the piece edited only when something was converted', async () => {
    const piece = await repo.createPiece({ title: 'Etude' });
    const ref = await repo.addScore(piece.id, 'etude.pdf', new Blob([pdf]));
    later('2026-10-09T12:00:00.000Z');
    await repo.importPdfMarks(piece.id, ref.file, {
      version: 1,
      pages: {},
      converted: 0,
      hidePdfAnnotations: false,
      skipped: [],
    });
    expect((await repo.getPiece(piece.id)).updatedAt).toBe(piece.updatedAt);

    const other = await repo.addScore(piece.id, 'other.pdf', new Blob([pdf]));
    const at = later('2026-10-09T13:00:00.000Z');
    await repo.importPdfMarks(piece.id, other.file, {
      version: 1,
      pages: {
        '1': [{ kind: 'stamp', id: 'p1', colour: '#ff0000', glyph: '1', x: 1, y: 1, size: 18 }],
      },
      converted: 1,
      hidePdfAnnotations: false,
      skipped: [],
    });
    expect((await repo.getPiece(piece.id)).updatedAt).toBe(at);
  });
});

describe('DataRepo metronome settings', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  let dir: string;

  const settings = {
    bpm: 80,
    beatsPerBar: 4,
    subdivision: 1 as const,
    accentFirstBeat: true,
    trainer: { enabled: false, stepBpm: 5, everyBars: 4, maxBpm: 160 },
  };
  const noGap = { enabled: false, play: 2, mute: 2 };

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('starts with no settings, then saves them as plain JSON stamped with the change time', async () => {
    expect(await repo.getSettings()).toBeNull();
    const at = Date.parse('2026-10-14T10:00:00.000Z');
    const saved = await repo.putMetronome({ settings, at });
    expect(saved).toEqual({
      metronome: { ...settings, sound: 'click', groove: 'rock', gap: noGap },
      updatedAt: '2026-10-14T10:00:00.000Z',
    });
    expect(changes.descriptions.at(-1)).toBe('Save metronome settings');
    expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))).toEqual(saved);
  });

  it('describes what changed in the commit message', async () => {
    await repo.putMetronome({ settings, at: 1000 });
    await repo.putMetronome({
      settings: { ...settings, bpm: 92, trainer: { ...settings.trainer, enabled: true } },
      at: 2000,
    });
    expect(changes.descriptions.at(-1)).toBe(
      'Metronome: bpm 80 → 92, trainer.enabled false → true',
    );
  });

  it('describes a switch to drums, and reads a settings.json written before drums existed', async () => {
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({ metronome: settings, updatedAt: '2026-10-14T10:00:00.000Z' }),
    );
    expect((await repo.getSettings())?.metronome).toMatchObject({ sound: 'click', groove: 'rock' });
    await repo.putMetronome({
      settings: { ...settings, sound: 'drums', groove: 'waltz', beatsPerBar: 3 },
      at: Date.parse('2026-10-15T10:00:00.000Z'),
    });
    expect(changes.descriptions.at(-1)).toBe(
      'Metronome: beatsPerBar 4 → 3, sound click → drums, groove rock → waltz',
    );
  });

  it('describes a gap click change in the commit message, and reads a settings.json written before it', async () => {
    await writeFile(
      join(dir, 'settings.json'),
      JSON.stringify({ metronome: settings, updatedAt: '2026-10-14T10:00:00.000Z' }),
    );
    expect((await repo.getSettings())?.metronome.gap).toEqual(noGap);
    await repo.putMetronome({
      settings: { ...settings, gap: { enabled: true, play: 3, mute: 1 } },
      at: Date.parse('2026-10-15T10:00:00.000Z'),
    });
    expect(changes.descriptions.at(-1)).toBe(
      'Metronome: gap.enabled false → true, gap.play 2 → 3, gap.mute 2 → 1',
    );
    expect((await repo.getSettings())?.metronome.gap).toEqual({ enabled: true, play: 3, mute: 1 });
  });

  it('refuses a gap click out of range', async () => {
    await expect(
      repo.putMetronome({
        settings: { ...settings, gap: { enabled: true, play: 0, mute: 1 } },
        at: 1,
      }),
    ).rejects.toThrow();
    await expect(
      repo.putMetronome({
        settings: { ...settings, gap: { enabled: true, play: 1, mute: 17 } },
        at: 1,
      }),
    ).rejects.toThrow();
  });

  it('keeps newer stored settings over an older save, and skips a save that changes nothing', async () => {
    await repo.putMetronome({ settings: { ...settings, bpm: 120 }, at: 5000 });
    const stale = await repo.putMetronome({ settings: { ...settings, bpm: 60 }, at: 4000 });
    expect(stale?.metronome.bpm).toBe(120);
    const before = changes.descriptions.length;
    await repo.putMetronome({ settings: { ...settings, bpm: 120 }, at: 6000 });
    expect(changes.descriptions).toHaveLength(before);
    expect((await repo.getSettings())?.updatedAt).toBe(new Date(5000).toISOString());
  });

  it('rejects settings out of range', async () => {
    await expect(repo.putMetronome({ settings: { ...settings, bpm: 5 }, at: 1 })).rejects.toThrow();
    await expect(
      repo.putMetronome({ settings: { ...settings, subdivision: 7 }, at: 1 }),
    ).rejects.toThrow();
  });
});

describe('DataRepo music files', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  let dir: string;
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const xml = new TextEncoder().encode('﻿  <?xml version="1.0"?><museScore version="4.50"/>');

  beforeEach(async () => {
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('stores MuseScore and MusicXML files untransposed, under music/', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const ref = await repo.addMusic(piece.id, 'Gran Vals.mscz', new Blob([zip]));
    expect(ref).toEqual({ file: 'gran-vals.mscz', name: 'Gran Vals', transpose: 0 });
    await repo.addMusic(piece.id, 'gran vals.mscx', new Blob([xml]));
    const stored = await repo.getPiece(piece.id);
    expect(stored.music.map((m) => m.file)).toEqual(['gran-vals.mscz', 'gran-vals.mscx']);
    expect(await repo.filePath(piece.id, file('gran-vals.mscz'))).toBe(
      join(dir, 'pieces', 'gran-vals', 'music', 'gran-vals.mscz'),
    );
    expect(changes.descriptions.at(-1)).toBe("Add music gran-vals.mscx to 'Gran Vals'");
  });

  it('stores a MIDI file under its own name and keeps it as music', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const ref = await repo.addMusic(
      piece.id,
      'Nocturne Op 9.mid',
      new Blob([makeMidi(PIANO_WALTZ)]),
    );
    expect(ref).toEqual({ file: 'nocturne-op-9.mid', name: 'Nocturne Op 9', transpose: 0 });
    await repo.addMusic(piece.id, 'other.MIDI', new Blob([makeMidi(PIANO_WALTZ)]));
    expect((await repo.getPiece(piece.id)).music.map((m) => m.file)).toEqual([
      'nocturne-op-9.mid',
      'other.midi',
    ]);
  });

  it('refuses a zip that is not a zip, XML that is not XML, and other file types', async () => {
    const piece = await repo.createPiece({ title: 'X' });
    await expect(repo.addMusic(piece.id, 'a.mscz', new Blob([xml]))).rejects.toThrow(/not a zip/);
    await expect(repo.addMusic(piece.id, 'a.musicxml', new Blob([zip]))).rejects.toThrow(/not XML/);
    await expect(repo.addMusic(piece.id, 'a.mid', new Blob([xml]))).rejects.toThrow(/not a MIDI/);
    await expect(repo.addMusic(piece.id, 'a.midi', new Blob([zip]))).rejects.toThrow(/not a MIDI/);
    await expect(repo.addMusic(piece.id, 'a.pdf', new Blob([zip]))).rejects.toThrow(
      /Music must be one of/,
    );
    await expect(repo.addScore(piece.id, 'a.mscz', new Blob([zip]))).rejects.toThrow();
  });

  it('saves a transposition and says so in the commit message', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const ref = await repo.addMusic(piece.id, 'vals.mxl', new Blob([zip]));
    const up = await repo.updatePiece(piece.id, { music: [{ ...ref, transpose: 2 }] });
    expect(up.music[0]?.transpose).toBe(2);
    expect(changes.descriptions.at(-1)).toBe("Transpose vals.mxl to +2 in 'Gran Vals'");
    await repo.updatePiece(piece.id, { music: [{ ...ref, transpose: 0 }] });
    expect(changes.descriptions.at(-1)).toBe(
      "Transpose vals.mxl to the written key in 'Gran Vals'",
    );
    await expect(
      repo.updatePiece(piece.id, { music: [{ ...ref, transpose: 30 }] }),
    ).rejects.toThrow();
    await expect(
      repo.updatePiece(piece.id, { music: [{ file: 'ghost.mscz', name: 'G', transpose: 0 }] }),
    ).rejects.toThrow(/only be renamed or reordered/);
  });

  it('transposes one music file without sending, or overwriting, the others', async () => {
    const piece = await repo.createPiece({ title: 'Two Files' });
    const a = await repo.addMusic(piece.id, 'a.mxl', new Blob([zip]));
    const b = await repo.addMusic(piece.id, 'b.mxl', new Blob([zip]));
    await repo.updatePiece(piece.id, { transposeFile: { file: b.file, transpose: 3 } });
    const up = await repo.updatePiece(piece.id, { transposeFile: { file: a.file, transpose: -5 } });
    expect(up.music.map((m) => [m.file, m.transpose])).toEqual([
      ['a.mxl', -5],
      ['b.mxl', 3],
    ]);
    expect(changes.descriptions.at(-1)).toBe("Transpose a.mxl to -5 in 'Two Files'");
    await repo.updatePiece(piece.id, { transposeFile: { file: b.file, transpose: 0 } });
    expect(changes.descriptions.at(-1)).toBe("Transpose b.mxl to the written key in 'Two Files'");
    await expect(
      repo.updatePiece(piece.id, { transposeFile: { file: 'ghost.mxl', transpose: 1 } }),
    ).rejects.toThrow(/Unknown music file/);
    await expect(
      repo.updatePiece(piece.id, { transposeFile: { file: a.file, transpose: 30 } }),
    ).rejects.toThrow();
    expect((await repo.getPiece(piece.id)).music.map((m) => m.transpose)).toEqual([-5, 0]);
  });

  it('removes a music file', async () => {
    const piece = await repo.createPiece({ title: 'Y' });
    const ref = await repo.addMusic(piece.id, 'y.mscz', new Blob([zip]));
    const next = await repo.removeFile(piece.id, ref.file);
    expect(next.music).toEqual([]);
    await expect(repo.filePath(piece.id, ref.file)).rejects.toThrow(NotFoundError);
  });
});

describe('DataRepo hard bits', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const bit = (over: Record<string, unknown> = {}) => ({
    id: 'b1',
    name: 'The run',
    from: 11,
    to: 15,
    fromBar: 12,
    toBar: 16,
    bestSpeed: 0.6,
    ...over,
  });

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('keeps hard bits per music file and says what changed', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const b = await repo.addMusic(piece.id, 'b.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit()]);
    expect(changes.descriptions.at(-1)).toBe("Mark hard bit 'The run' in 'Gran Vals' (a.mscz)");
    await repo.putFileHardBits(piece.id, b.file, [bit({ id: 'b2', name: 'Coda' })]);
    await repo.putFileHardBits(piece.id, a.file, [bit({ bestSpeed: 0.75 })]);
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' up to 75% in 'Gran Vals' (a.mscz)",
    );
    const stored = await repo.getHardBits(piece.id);
    expect(Object.keys(stored.files)).toEqual(['b.mscz', 'a.mscz']);
    expect(stored.files['b.mscz']?.[0]?.name).toBe('Coda');
    await repo.removeHardBit(piece.id, a.file, 'b1');
    expect(changes.descriptions.at(-1)).toBe("Remove hard bit 'The run' in 'Gran Vals' (a.mscz)");
    expect(Object.keys((await repo.getHardBits(piece.id)).files)).toEqual(['b.mscz']);
  });

  it('removes one hard bit by id and keeps the others, whatever list the device last saw', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', name: 'Opening' })]);
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'x', name: 'Fast run' })]);
    await repo.removeHardBit(piece.id, a.file, 'a1');
    expect((await repo.getHardBits(piece.id)).files['a.mscz']?.map((b) => b.id)).toEqual(['x']);
    const writes = changes.descriptions.length;
    await repo.removeHardBit(piece.id, a.file, 'a1');
    expect(changes.descriptions).toHaveLength(writes);
    expect((await repo.getHardBits(piece.id)).files['a.mscz']?.map((b) => b.id)).toEqual(['x']);
  });

  it('keeps the stored best speeds when a list names a bit again, and files the sender’s own best for a new one', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0 })]);
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.9 });
    await repo.putFileHardBits(piece.id, a.file, [
      bit({ id: 'a1', name: 'Renamed', bestSpeed: 0 }),
      bit({ id: 'y', bestSpeed: 0.5 }),
    ]);
    const stored = (await repo.getHardBits(piece.id)).files['a.mscz'];
    expect(stored?.map((b) => [b.id, b.name, b.bestSpeed])).toEqual([
      ['a1', 'Renamed', 0.9],
      ['y', 'The run', 0.5],
    ]);
  });

  it('keeps a best speed for each hand, raises each only when faster, and counts a save with no hand as both', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0 })]);
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.85, hand: 'right' });
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' right hand up to 85% in 'Gran Vals' (a.mscz)",
    );
    const writes = changes.descriptions.length;
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.8, hand: 'right' });
    expect(changes.descriptions).toHaveLength(writes);
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.7, hand: 'left' });
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' left hand up to 70% in 'Gran Vals' (a.mscz)",
    );
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.6 });
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' up to 60% in 'Gran Vals' (a.mscz)",
    );
    const [stored] = (await repo.getHardBits(piece.id)).files['a.mscz'] ?? [];
    expect(stored).toMatchObject({ bestSpeed: 0.6, bestHand: { right: 0.85, left: 0.7 } });
  });

  it('keeps a second person’s hand bests apart from the owner’s', async () => {
    const dewi = personOf('dewi@example.com', 'dewi');
    const wife = personOf('wife@example.com', 'dewi');
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0 })], dewi);
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.9, hand: 'right' }, dewi);
    await repo.putHardBitBest(piece.id, a.file, 'a1', { bestSpeed: 0.4, hand: 'right' }, wife);
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' right hand up to 40% for wife in 'Gran Vals' (a.mscz)",
    );
    const his = (await repo.getHardBits(piece.id, dewi)).files['a.mscz']?.[0];
    const hers = (await repo.getHardBits(piece.id, wife)).files['a.mscz']?.[0];
    expect(his?.bestHand).toEqual({ right: 0.9 });
    expect(hers?.bestHand).toEqual({ right: 0.4 });
    expect(hers?.bestHandBy).toBeUndefined();
  });

  it('keeps a hard bit another device added when a stale list from this one arrives', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', name: 'Opening' })]);
    await repo.putFileHardBits(piece.id, a.file, [
      bit({ id: 'a1', name: 'Opening' }),
      bit({ id: 'x', name: 'Fast run' }),
    ]);
    await repo.putFileHardBits(piece.id, a.file, [
      bit({ id: 'a1', name: 'Opening' }),
      bit({ id: 'y', name: 'Coda' }),
    ]);
    const stored = await repo.getHardBits(piece.id);
    expect(stored.files['a.mscz']?.map((b) => b.id)).toEqual(['a1', 'x', 'y']);
  });

  it('refuses hard bits for a file the piece does not have, or that end before they start', async () => {
    const piece = await repo.createPiece({ title: 'X' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await expect(repo.putFileHardBits(piece.id, file('ghost.mscz'), [bit()])).rejects.toThrow(
      /Unknown music file/,
    );
    await expect(
      repo.putFileHardBits(piece.id, a.file, [bit({ from: 5, to: 2 })]),
    ).rejects.toThrow();
  });

  const cold = (day: string, speed: number, over: Record<string, unknown> = {}) => ({
    day,
    at: `${day}T09:30:00.000Z`,
    speed,
    ...over,
  });

  it('keeps the first cold try of each day, replaces it on a later day and never on the same or an earlier one', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0.9 })]);
    const first = await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.6));
    expect(first.files['a.mscz']?.[0]?.cold).toEqual({
      day: '2026-12-09',
      at: '2026-12-09T09:30:00.000Z',
      speed: 0.6,
      hand: 'both',
    });
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' cold try 60% in 'Gran Vals' (a.mscz)",
    );
    const writes = changes.descriptions.length;
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.8));
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-08', 0.3));
    expect(changes.descriptions).toHaveLength(writes);
    expect((await repo.getHardBits(piece.id)).files['a.mscz']?.[0]?.cold?.speed).toBe(0.6);

    await repo.putHardBitCold(
      piece.id,
      a.file,
      'a1',
      cold('2026-12-10', 0.7, { hand: 'right', clean: false }),
    );
    const [stored] = (await repo.getHardBits(piece.id)).files['a.mscz'] ?? [];
    expect(stored?.cold).toMatchObject({
      day: '2026-12-10',
      speed: 0.7,
      hand: 'right',
      clean: false,
    });
    expect(stored?.bestSpeed).toBe(0.9);
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' cold try 70% in 'Gran Vals' (a.mscz)",
    );
  });

  it('refuses a cold try for a bit that is not there, or that is not a plausible try', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1' })]);
    await expect(
      repo.putHardBitCold(piece.id, a.file, 'ghost', cold('2026-12-09', 0.6)),
    ).rejects.toThrow(NotFoundError);
    await expect(
      repo.putHardBitCold(piece.id, a.file, 'a1', cold('9 Dec 2026', 0.6)),
    ).rejects.toThrow();
    await expect(
      repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0)),
    ).rejects.toThrow();
    await expect(
      repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 2.5)),
    ).rejects.toThrow();
  });

  it('keeps a second person’s cold try apart from the owner’s, each on their own day', async () => {
    const dewi = personOf('dewi@example.com', 'dewi');
    const wife = personOf('wife@example.com', 'dewi');
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0 })], dewi);
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.9), dewi);
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.4), wife);
    expect(changes.descriptions.at(-1)).toBe(
      "Hard bit 'The run' cold try 40% for wife in 'Gran Vals' (a.mscz)",
    );
    const his = (await repo.getHardBits(piece.id, dewi)).files['a.mscz']?.[0];
    const hers = (await repo.getHardBits(piece.id, wife)).files['a.mscz']?.[0];
    expect(his?.cold?.speed).toBe(0.9);
    expect(hers?.cold?.speed).toBe(0.4);
    expect(his?.coldBy).toBeUndefined();
    expect(hers?.coldBy).toBeUndefined();
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-10', 0.5), wife);
    expect((await repo.getHardBits(piece.id, dewi)).files['a.mscz']?.[0]?.cold?.speed).toBe(0.9);
    expect((await repo.getHardBits(piece.id, wife)).files['a.mscz']?.[0]?.cold?.speed).toBe(0.5);
  });

  it('keeps stored cold tries when a list names the bit again, and ignores one a device tries to send in a list', async () => {
    const dewi = personOf('dewi@example.com', 'dewi');
    const wife = personOf('wife@example.com', 'dewi');
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0 })], dewi);
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.9), dewi);
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.4), wife);
    await repo.putFileHardBits(
      piece.id,
      a.file,
      [
        bit({ id: 'a1', name: 'Renamed', bestSpeed: 0, cold: cold('2026-12-11', 0.1) }),
        bit({ id: 'n1', name: 'New', cold: cold('2026-12-11', 0.1) }),
      ],
      wife,
    );
    const hers = (await repo.getHardBits(piece.id, wife)).files['a.mscz'];
    expect(hers?.map((b) => [b.name, b.cold?.speed])).toEqual([
      ['Renamed', 0.4],
      ['New', undefined],
    ]);
    expect((await repo.getHardBits(piece.id, dewi)).files['a.mscz']?.[0]?.cold?.speed).toBe(0.9);
  });

  it('leaves Practise today alone: a cold try changes nothing in the facts it ranks', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0.55 })]);
    const before = await repo.getTodayFacts();
    await repo.putHardBitCold(piece.id, a.file, 'a1', cold('2026-12-09', 0.2, { clean: false }));
    expect(await repo.getTodayFacts()).toEqual(before);
  });

  it('reads hard bits written before cold tries existed, with no cold try', async () => {
    const piece = await repo.createPiece({ title: 'Gran Vals' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit({ id: 'a1', bestSpeed: 0.7 })]);
    const [stored] = (await repo.getHardBits(piece.id)).files['a.mscz'] ?? [];
    expect(stored).toMatchObject({ id: 'a1', bestSpeed: 0.7 });
    expect(stored).not.toHaveProperty('cold');
    expect(stored).not.toHaveProperty('coldBy');
  });

  it('drops a music file’s hard bits when the file is removed', async () => {
    const piece = await repo.createPiece({ title: 'Y' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(piece.id, a.file, [bit()]);
    await repo.removeFile(piece.id, a.file);
    expect((await repo.getHardBits(piece.id)).files).toEqual({});
  });
});

describe('DataRepo fingering', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('keeps one finger per written note per music file, and says which note in the commit', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const b = await repo.addMusic(piece.id, 'b.mscz', new Blob([zip]));
    await repo.putFinger(piece.id, a.file, {
      note: 's0m4t9600p70',
      finger: '3',
      label: 'B♭4 in bar 5',
    });
    expect(changes.descriptions.at(-1)).toBe("Finger 3 on B♭4 in bar 5 of 'Nocturne' (a.mscz)");
    await repo.putFinger(piece.id, a.file, {
      note: 's1m0t0p46',
      finger: '5',
      label: 'B♭2 in bar 1',
    });
    await repo.putFinger(piece.id, b.file, {
      note: 's0m0t0p60',
      finger: '1',
      label: 'C4 in bar 1',
    });
    const after = await repo.putFinger(piece.id, a.file, {
      note: 's0m4t9600p70',
      finger: '2',
      label: 'B♭4 in bar 5',
    });
    expect(after).toEqual({ notes: { s0m4t9600p70: '2', s1m0t0p46: '5' } });
    await repo.putFinger(piece.id, a.file, {
      note: 's1m0t0p46',
      finger: null,
      label: 'B♭2 in bar 1',
    });
    expect(changes.descriptions.at(-1)).toBe("Clear finger on B♭2 in bar 1 of 'Nocturne' (a.mscz)");
    expect(await repo.getFingering(piece.id)).toEqual({
      files: { 'a.mscz': { s0m4t9600p70: '2' }, 'b.mscz': { s0m0t0p60: '1' } },
    });
  });

  it('refuses a finger for an unknown file, a made-up note key or a finger outside 1-5', async () => {
    const piece = await repo.createPiece({ title: 'X' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await expect(
      repo.putFinger(piece.id, file('ghost.mscz'), { note: 's0m0t0p60', finger: '1', label: 'C4' }),
    ).rejects.toThrow(/Unknown music file/);
    await expect(
      repo.putFinger(piece.id, a.file, { note: '../evil', finger: '1', label: 'C4' }),
    ).rejects.toThrow();
    await expect(
      repo.putFinger(piece.id, a.file, { note: 's0m0t0p60', finger: '6', label: 'C4' }),
    ).rejects.toThrow();
  });

  it('keeps a finger on a grace note before the first beat, whose tick is negative', async () => {
    const piece = await repo.createPiece({ title: 'Grace' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const saved = await repo.putFinger(piece.id, a.file, {
      note: 's0m0t-60p66',
      finger: '2',
      label: 'F♯4 in bar 1',
    });
    expect(saved).toEqual({ notes: { 's0m0t-60p66': '2' } });
    expect((await repo.getFingering(piece.id)).files).toEqual({
      'a.mscz': { 's0m0t-60p66': '2' },
    });
  });

  it('drops a music file’s fingering when the file is removed', async () => {
    const piece = await repo.createPiece({ title: 'Y' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFinger(piece.id, a.file, { note: 's0m0t0p60', finger: '1', label: 'C4' });
    await repo.removeFile(piece.id, a.file);
    expect((await repo.getFingering(piece.id)).files).toEqual({});
  });
});

describe('DataRepo hand moves', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  it('starts with no hand moves, for every piece', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    expect(await repo.getHands(piece.id)).toEqual({ files: {} });
  });

  it('keeps one hand per written note per music file, and says which note in the commit', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const b = await repo.addMusic(piece.id, 'b.mscz', new Blob([zip]));
    const first = await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m4t9600p70', hand: 'left' }],
      label: 'B♭4 in bar 5',
    });
    expect(first).toEqual({ notes: { s0m4t9600p70: 'left' } });
    expect(changes.descriptions.at(-1)).toBe("Left hand for B♭4 in bar 5 of 'Nocturne' (a.mscz)");
    await repo.putHands(piece.id, b.file, {
      notes: [{ note: 's0m0t0p60', hand: 'right' }],
      label: 'C4 in bar 1',
    });
    expect(changes.descriptions.at(-1)).toBe("Right hand for C4 in bar 1 of 'Nocturne' (b.mscz)");
    expect(await repo.getHands(piece.id)).toEqual({
      files: { 'a.mscz': { s0m4t9600p70: 'left' }, 'b.mscz': { s0m0t0p60: 'right' } },
    });
  });

  it('moves a whole chord in one request and one commit, never the whole document', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m0t0p36', hand: 'left' }],
      label: 'C2 in bar 1',
    });
    const before = changes.descriptions.length;
    const saved = await repo.putHands(piece.id, a.file, {
      notes: [
        { note: 's0m1t480p60', hand: 'right' },
        { note: 's0m1t480p64', hand: 'right' },
        { note: 's0m1t480p67', hand: 'right' },
      ],
      label: 'C4 in bar 2 and 2 more',
    });
    expect(saved).toEqual({
      notes: {
        s0m0t0p36: 'left',
        s0m1t480p60: 'right',
        s0m1t480p64: 'right',
        s0m1t480p67: 'right',
      },
    });
    expect(changes.descriptions.length - before).toBe(1);
    expect(changes.descriptions.at(-1)).toBe(
      "Right hand for C4 in bar 2 and 2 more of 'Nocturne' (a.mscz)",
    );
  });

  it('clears a note or a chord with null, says so in the commit, and drops the file when it is empty', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putHands(piece.id, a.file, {
      notes: [
        { note: 's0m0t0p60', hand: 'left' },
        { note: 's0m0t0p64', hand: 'left' },
      ],
      label: 'C4 in bar 1 and 1 more',
    });
    const one = await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m0t0p60', hand: null }],
      label: 'C4 in bar 1',
    });
    expect(one).toEqual({ notes: { s0m0t0p64: 'left' } });
    expect(changes.descriptions.at(-1)).toBe("Auto hand for C4 in bar 1 of 'Nocturne' (a.mscz)");
    const none = await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m0t0p64', hand: null }],
      label: 'E4 in bar 1',
    });
    expect(none).toEqual({ notes: {} });
    expect(await repo.getHands(piece.id)).toEqual({ files: {} });
  });

  it('writes and commits nothing when the hand is already what was asked', async () => {
    const piece = await repo.createPiece({ title: 'Nocturne' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m0t0p60', hand: 'left' }],
      label: 'C4 in bar 1',
    });
    const before = changes.descriptions.length;
    const again = await repo.putHands(piece.id, a.file, {
      notes: [
        { note: 's0m0t0p60', hand: 'left' },
        { note: 's0m0t0p99', hand: null },
      ],
      label: 'C4 in bar 1',
    });
    expect(again).toEqual({ notes: { s0m0t0p60: 'left' } });
    expect(changes.descriptions.length).toBe(before);
  });

  it('refuses a hand for an unknown file, a made-up note key, a hand that is not right or left, or nothing', async () => {
    const piece = await repo.createPiece({ title: 'X' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const one = (note: string, hand: string) => ({
      notes: [{ note, hand }],
      label: 'C4',
    });
    await expect(
      repo.putHands(piece.id, file('ghost.mscz'), one('s0m0t0p60', 'left')),
    ).rejects.toThrow(/Unknown music file/);
    await expect(repo.putHands(piece.id, a.file, one('../evil', 'left'))).rejects.toThrow();
    await expect(repo.putHands(piece.id, a.file, one('s0m0t0p60', 'both'))).rejects.toThrow();
    await expect(repo.putHands(piece.id, a.file, { notes: [], label: 'C4' })).rejects.toThrow();
  });

  it('does not touch the fingering, and the fingering does not touch the hands', async () => {
    const piece = await repo.createPiece({ title: 'X' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.putFinger(piece.id, a.file, { note: 's0m0t0p60', finger: '1', label: 'C4' });
    await repo.putHands(piece.id, a.file, {
      notes: [{ note: 's0m0t0p60', hand: 'left' }],
      label: 'C4',
    });
    await repo.putFinger(piece.id, a.file, { note: 's0m0t0p60', finger: null, label: 'C4' });
    expect(await repo.getHands(piece.id)).toEqual({
      files: { 'a.mscz': { s0m0t0p60: 'left' } },
    });
    expect((await repo.getFingering(piece.id)).files).toEqual({});
  });

  it('drops a music file’s hand moves when the file is removed, and only that file’s', async () => {
    const piece = await repo.createPiece({ title: 'Y' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    const b = await repo.addMusic(piece.id, 'b.mscz', new Blob([zip]));
    for (const m of [a, b])
      await repo.putHands(piece.id, m.file, {
        notes: [{ note: 's0m0t0p60', hand: 'left' }],
        label: 'C4',
      });
    await repo.removeFile(piece.id, a.file);
    expect((await repo.getHands(piece.id)).files).toEqual({
      'b.mscz': { s0m0t0p60: 'left' },
    });
  });

  it('leaves no hands file behind when a file with no hand moves is removed', async () => {
    const piece = await repo.createPiece({ title: 'Z' });
    const a = await repo.addMusic(piece.id, 'a.mscz', new Blob([zip]));
    await repo.removeFile(piece.id, a.file);
    expect(await repo.getHands(piece.id)).toEqual({ files: {} });
    expect(await readdir(repo.path('pieces', piece.id))).not.toContain('hands.json');
  });
});

describe('DataRepo practise-today facts', () => {
  let cleanup: () => Promise<void>;
  let repo: DataRepo;
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
  const dewi = personOf('dewi@example.com', 'dewi');
  const wife = personOf('wife@example.com', 'dewi');
  const bit = { id: 'b1', name: 'The run', from: 11, to: 15, fromBar: 12, toBar: 16 };

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    repo = new DataRepo({ dir, changes: new RecordingChanges(), log: silentLog });
  });
  afterEach(async () => cleanup());

  it('lists only pieces that are pinned or have hard bits, with the asker’s own numbers', async () => {
    const vals = await repo.createPiece({ title: 'Gran Vals', targetBpm: 120 });
    const music = await repo.addMusic(vals.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(vals.id, music.file, [{ ...bit, bestSpeed: 0.55 }], dewi);
    await repo.putHardBitBest(vals.id, music.file, 'b1', { bestSpeed: 0.9 }, wife);
    await repo.createPiece({ title: 'Plain' });
    const pinned = await repo.createPiece({ title: 'Pinned one' });
    await repo.updatePiece(pinned.id, { pinned: true });
    await repo.addSession(
      {
        pieceId: vals.id,
        startedAt: '2026-10-30T10:00:00.000Z',
        durationSec: 600,
        bpm: 90,
        note: '',
      },
      dewi,
    );
    await repo.addSession(
      {
        pieceId: vals.id,
        startedAt: '2026-11-01T10:00:00.000Z',
        durationSec: 600,
        bpm: 100,
        note: '',
      },
      wife,
    );

    const mine = await repo.getTodayFacts(dewi);
    expect(mine.pieces.map((p) => p.id)).toEqual(['gran-vals', 'pinned-one']);
    expect(mine.pieces[0]).toMatchObject({
      title: 'Gran Vals',
      pinned: false,
      targetBpm: 120,
      lastPractisedAt: Date.parse('2026-10-30T10:00:00.000Z'),
      bestBpm: 90,
      bits: [
        { file: 'a.mscz', id: 'b1', name: 'The run', fromBar: 12, toBar: 16, bestSpeed: 0.55 },
      ],
    });
    expect(mine.pieces[1]).toMatchObject({
      pinned: true,
      lastPractisedAt: null,
      bestBpm: null,
      bits: [],
    });

    const hers = await repo.getTodayFacts(wife);
    expect(hers.pieces[0]).toMatchObject({
      lastPractisedAt: Date.parse('2026-11-01T10:00:00.000Z'),
      bestBpm: 100,
      bits: [{ bestSpeed: 0.9 }],
    });
  });

  it('carries each hand’s best for the asker, as the play-along chip reads it', async () => {
    const vals = await repo.createPiece({ title: 'Gran Vals' });
    const music = await repo.addMusic(vals.id, 'a.mscz', new Blob([zip]));
    await repo.putFileHardBits(vals.id, music.file, [{ ...bit, bestSpeed: 0.55 }], dewi);
    await repo.putHardBitBest(vals.id, music.file, 'b1', { bestSpeed: 0.85, hand: 'right' }, dewi);
    await repo.putHardBitBest(vals.id, music.file, 'b1', { bestSpeed: 0.4, hand: 'left' }, wife);

    const mine = await repo.getTodayFacts(dewi);
    expect(mine.pieces[0]?.bits[0]).toMatchObject({ bestSpeed: 0.55, bestHand: { right: 0.85 } });
    const hers = await repo.getTodayFacts(wife);
    expect(hers.pieces[0]?.bits[0]).toMatchObject({ bestHand: { left: 0.4 } });
    expect(hers.pieces[0]?.bits[0]?.bestHand).not.toHaveProperty('right');
  });

  it('lists a piece tagged warm-up even when it is not pinned and has no bit, with its tags', async () => {
    await repo.createPiece({ title: 'Plain' });
    await repo.createPiece({ title: 'Scales', tags: ['Warm-Up', 'technique'] });
    await repo.createPiece({ title: 'Arpeggios', tags: ['warmup'] });
    await repo.createPiece({ title: 'Cool down', tags: ['warm-ups'] });

    const facts = await repo.getTodayFacts(dewi);
    expect(facts.pieces.map((p) => p.title).sort()).toEqual(['Arpeggios', 'Scales']);
    const scales = facts.pieces.find((p) => p.title === 'Scales');
    expect(scales).toMatchObject({ pinned: false, bits: [], spots: [] });
    expect(scales?.tags).toEqual(['Warm-Up', 'technique']);
    expect((await repo.getTodayFacts(wife)).pieces.map((p) => p.title).sort()).toEqual([
      'Arpeggios',
      'Scales',
    ]);
  });

  it('carries the tags of a piece that is listed for another reason', async () => {
    const vals = await repo.createPiece({ title: 'Gran Vals', tags: ['waltz'] });
    await repo.updatePiece(vals.id, { pinned: true });
    expect((await repo.getTodayFacts(dewi)).pieces[0]?.tags).toEqual(['waltz']);
  });

  it('is empty for an empty library', async () => {
    expect(await repo.getTodayFacts(dewi)).toEqual({ pieces: [] });
  });
});

describe('DataRepo hard spots', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const dewi = personOf('dewi@example.com', 'dewi');
  const wife = personOf('wife@example.com', 'dewi');

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  async function etude() {
    const piece = await repo.createPiece({ title: 'Etude' });
    const ref = await repo.addScore(piece.id, 'etude.pdf', new Blob([pdf]));
    await repo.putBookmark(piece.id, {
      id: 'm1',
      name: 'Bars 17-32',
      score: ref.file,
      page: 2,
      y: 100,
    });
    await repo.putBookmark(piece.id, { id: 'm2', name: 'Coda', score: ref.file, page: 3, y: 10 });
    return piece.id;
  }
  const markOf = async (id: Slug, bookmark: string) => {
    const mark = (await repo.getPiece(id)).bookmarks.find((b) => b.id === bookmark);
    if (!mark) throw new Error(`no bookmark ${bookmark}`);
    return mark;
  };

  it('gives a bookmark a target tempo, says so, and clears it back to a plain bookmark', async () => {
    const id = await etude();
    const before = (await repo.getPiece(id)).updatedAt;
    const set = await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    expect(set.bookmarks[0]).toMatchObject({ id: 'm1', targetBpm: 100 });
    expect(set.bookmarks[1]).not.toHaveProperty('targetBpm');
    expect(changes.descriptions.at(-1)).toBe("Hard spot 'Bars 17-32' target 100 bpm in 'Etude'");
    expect((await repo.getPiece(id)).updatedAt).toBe(before);

    const writes = changes.descriptions.length;
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    expect(changes.descriptions).toHaveLength(writes);

    await repo.putBookmarkBest(id, 'm1', { bpm: 70 }, dewi);
    const cleared = await repo.putBookmarkTarget(id, 'm1', { targetBpm: null }, dewi);
    expect(cleared.bookmarks[0]).not.toHaveProperty('targetBpm');
    expect(changes.descriptions.at(-1)).toBe(
      "Bookmark 'Bars 17-32' is a plain bookmark again in 'Etude'",
    );
    expect((await markOf(id, 'm1')).bestBpm).toBe(70);
  });

  it('raises a best only when it is faster, and refuses one for a bookmark with no target', async () => {
    const id = await etude();
    await expect(repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi)).rejects.toBeInstanceOf(
      RejectedError,
    );
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    const first = await repo.putBookmarkBest(id, 'm1', { bpm: 60 }, dewi);
    expect(first.bookmarks[0]?.bestBpm).toBe(60);
    expect(changes.descriptions.at(-1)).toBe("Hard spot 'Bars 17-32' up to 60 bpm in 'Etude'");
    const writes = changes.descriptions.length;
    const slower = await repo.putBookmarkBest(id, 'm1', { bpm: 55 }, dewi);
    expect(slower.bookmarks[0]?.bestBpm).toBe(60);
    expect(changes.descriptions).toHaveLength(writes);
    await repo.putBookmarkBest(id, 'm1', { bpm: 75 }, dewi);
    expect((await markOf(id, 'm1')).bestBpm).toBe(75);
  });

  it('refuses a tempo outside 20 to 400 and a bookmark that is not there', async () => {
    const id = await etude();
    await expect(repo.putBookmarkTarget(id, 'm1', { targetBpm: 10 }, dewi)).rejects.toThrow();
    await expect(
      repo.putBookmarkTarget(id, 'nope', { targetBpm: 90 }, dewi),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.putBookmarkBest(id, 'nope', { bpm: 90 }, dewi)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('keeps a second person’s best apart from the owner’s, and shows each their own', async () => {
    const id = await etude();
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);
    const hers = await repo.putBookmarkBest(id, 'm1', { bpm: 45 }, wife);
    expect(hers.bookmarks[0]).toMatchObject({ targetBpm: 100, bestBpm: 45 });
    expect(changes.descriptions.at(-1)).toBe(
      "Hard spot 'Bars 17-32' up to 45 bpm for wife in 'Etude'",
    );
    const stored = await markOf(id, 'm1');
    expect(stored).toMatchObject({ bestBpm: 80, best: { wife: 45 } });
    expect(pieceFor(dewi, await repo.getPiece(id)).bookmarks[0]?.bestBpm).toBe(80);
    expect(pieceFor(wife, await repo.getPiece(id)).bookmarks[0]?.bestBpm).toBe(45);
  });

  it('keeps every tempo when a device renames a bookmark, whatever tempo fields it still holds', async () => {
    const id = await etude();
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 45 }, wife);
    const stored = (await repo.getPiece(id)).bookmarks;
    const sent = { ...stored[0]!, name: 'Renamed', targetBpm: 5, bestBpm: 5, best: { wife: 5 } };
    const next = await repo.putBookmark(id, sent, dewi);
    expect(next.bookmarks.map((b) => b.name)).toEqual(['Renamed', 'Coda']);
    expect(next.bookmarks[0]).toMatchObject({ targetBpm: 100, bestBpm: 80 });
    expect((await repo.getPiece(id)).bookmarks[0]).toMatchObject({ best: { wife: 45 } });
    expect(next.bookmarks[1]).not.toHaveProperty('targetBpm');
  });

  it('serves a piece written before hard spots existed, and a spot writes only its own fields', async () => {
    const id = await etude();
    const raw = JSON.parse(await readFile(repo.path('pieces', id, 'piece.json'), 'utf8')) as {
      bookmarks: Record<string, unknown>[];
    };
    expect(raw.bookmarks[0]).toEqual({
      id: 'm1',
      name: 'Bars 17-32',
      score: 'etude.pdf',
      page: 2,
      y: 100,
    });
    expect((await repo.getPiece(id)).bookmarks[0]).toEqual(raw.bookmarks[0]);
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    const after = JSON.parse(await readFile(repo.path('pieces', id, 'piece.json'), 'utf8')) as {
      bookmarks: Record<string, unknown>[];
    };
    expect(after.bookmarks[0]).toEqual({ ...raw.bookmarks[0], targetBpm: 100 });
    expect(after.bookmarks[1]).toEqual(raw.bookmarks[1]);
  });

  it('lists a spot in the practise-today facts for the asker, and a piece with only a spot', async () => {
    const id = await etude();
    await repo.createPiece({ title: 'Plain' });
    expect((await repo.getTodayFacts(dewi)).pieces).toEqual([]);
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 80 }, dewi);
    await repo.putBookmarkBest(id, 'm1', { bpm: 45 }, wife);
    const mine = await repo.getTodayFacts(dewi);
    expect(mine.pieces.map((p) => p.id)).toEqual([id]);
    expect(mine.pieces[0]?.spots).toEqual([
      { file: 'etude.pdf', id: 'm1', name: 'Bars 17-32', page: 2, targetBpm: 100, bestBpm: 80 },
    ]);
    expect((await repo.getTodayFacts(wife)).pieces[0]?.spots[0]?.bestBpm).toBe(45);
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: null }, dewi);
    expect((await repo.getTodayFacts(dewi)).pieces).toEqual([]);
  });

  it('drops a spot when its PDF is removed', async () => {
    const id = await etude();
    await repo.putBookmarkTarget(id, 'm1', { targetBpm: 100 }, dewi);
    await repo.removeFile(id, file('etude.pdf'));
    expect((await repo.getTodayFacts(dewi)).pieces).toEqual([]);
  });
});

describe('DataRepo bookmarks one at a time', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;
  const dewi = personOf('dewi@example.com', 'dewi');
  const wife = personOf('wife@example.com', 'dewi');
  const mark = (id: string, name: string, page = 1) => ({
    id,
    name,
    score: 'etude.pdf',
    page,
    y: 10,
  });

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  async function etude() {
    const piece = await repo.createPiece({ title: 'Etude' });
    await repo.addScore(piece.id, 'etude.pdf', new Blob([pdf]));
    return piece.id;
  }
  const idsOf = async (id: Slug) => (await repo.getPiece(id)).bookmarks.map((b) => b.id);

  it('keeps both bookmarks when a device that never saw the first adds a second', async () => {
    const id = await etude();
    await repo.putBookmark(id, mark('a', 'Intro'), dewi);
    const next = await repo.putBookmark(id, mark('b', 'Coda', 3), dewi);
    expect(next.bookmarks.map((b) => b.id)).toEqual(['a', 'b']);
    expect(await idsOf(id)).toEqual(['a', 'b']);
    expect(changes.descriptions.at(-1)).toBe("Add bookmark 'Coda' to 'Etude'");
  });

  it('removes one bookmark by id, and a device that still shows it cannot bring it back by adding another', async () => {
    const id = await etude();
    await repo.putBookmark(id, mark('a', 'Intro'), dewi);
    await repo.putBookmark(id, mark('b', 'Coda'), dewi);
    const left = await repo.removeBookmark(id, 'a', dewi);
    expect(left.bookmarks.map((b) => b.id)).toEqual(['b']);
    expect(changes.descriptions.at(-1)).toBe("Remove bookmark 'Intro' from 'Etude'");
    await repo.putBookmark(id, mark('c', 'Bridge'), dewi);
    expect(await idsOf(id)).toEqual(['b', 'c']);
  });

  it('writes nothing when the bookmark to remove is already gone', async () => {
    const id = await etude();
    await repo.putBookmark(id, mark('a', 'Intro'), dewi);
    await repo.removeBookmark(id, 'a', dewi);
    const writes = changes.descriptions.length;
    const again = await repo.removeBookmark(id, 'a', dewi);
    expect(again.bookmarks).toEqual([]);
    expect(changes.descriptions).toHaveLength(writes);
  });

  it('treats adding an id that exists as an update: no duplicate, and the tempos stay', async () => {
    const id = await etude();
    await repo.putBookmark(id, mark('a', 'Intro'), dewi);
    await repo.putBookmarkTarget(id, 'a', { targetBpm: 100 }, dewi);
    await repo.putBookmarkBest(id, 'a', { bpm: 80 }, dewi);
    await repo.putBookmarkBest(id, 'a', { bpm: 45 }, wife);
    const next = await repo.putBookmark(id, { ...mark('a', 'Renamed', 2), y: 99 }, dewi);
    expect(next.bookmarks).toHaveLength(1);
    expect(next.bookmarks[0]).toMatchObject({
      id: 'a',
      name: 'Renamed',
      page: 2,
      y: 99,
      targetBpm: 100,
      bestBpm: 80,
    });
    expect((await repo.getPiece(id)).bookmarks[0]).toMatchObject({ best: { wife: 45 } });
    expect(changes.descriptions.at(-1)).toBe("Edit bookmark 'Renamed' in 'Etude'");
    const writes = changes.descriptions.length;
    await repo.putBookmark(id, { ...mark('a', 'Renamed', 2), y: 99 }, dewi);
    expect(changes.descriptions).toHaveLength(writes);
  });

  it('refuses a bookmark on a score the piece does not have, and a malformed one', async () => {
    const id = await etude();
    await expect(
      repo.putBookmark(id, { ...mark('a', 'Intro'), score: 'ghost.pdf' }, dewi),
    ).rejects.toBeInstanceOf(RejectedError);
    await expect(repo.putBookmark(id, { id: 'a', name: '' }, dewi)).rejects.toThrow();
    expect(await idsOf(id)).toEqual([]);
  });

  it('answers with the piece as the asker sees it', async () => {
    const id = await etude();
    await repo.putBookmark(id, mark('a', 'Intro'), dewi);
    await repo.putBookmarkTarget(id, 'a', { targetBpm: 100 }, dewi);
    await repo.putBookmarkBest(id, 'a', { bpm: 80 }, dewi);
    await repo.putBookmarkBest(id, 'a', { bpm: 45 }, wife);
    const hers = await repo.putBookmark(id, mark('b', 'Coda'), wife);
    expect(hers.bookmarks[0]).toMatchObject({ id: 'a', bestBpm: 45 });
    expect(hers.bookmarks[0]).not.toHaveProperty('best');
  });

  it('no longer takes the whole list as a piece patch', async () => {
    const id = await etude();
    await expect(repo.updatePiece(id, { bookmarks: [mark('a', 'Intro')] })).rejects.toThrow();
    expect(await idsOf(id)).toEqual([]);
  });
});

describe('DataRepo setlist membership one at a time', () => {
  let cleanup: () => Promise<void>;
  let changes: RecordingChanges;
  let repo: DataRepo;

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    changes = new RecordingChanges();
    repo = new DataRepo({ dir, changes, log: silentLog });
  });
  afterEach(async () => cleanup());

  async function threePieces() {
    const a = await repo.createPiece({ title: 'Alpha' });
    const b = await repo.createPiece({ title: 'Beta' });
    const c = await repo.createPiece({ title: 'Gamma' });
    await repo.putSetlists({
      setlists: [
        { id: 'warm', name: 'Warm-ups', pieceIds: [a.id] },
        { id: 'gig', name: 'Gig', pieceIds: [c.id] },
      ],
    });
    return { a: a.id, b: b.id, c: c.id };
  }
  const idsOf = async (list: string) =>
    (await repo.getSetlists()).setlists.find((s) => s.id === list)?.pieceIds;

  it('keeps a piece another device added when a stale device adds a different one', async () => {
    const { a, b, c } = await threePieces();
    await repo.addToSetlist('warm', { pieceId: b });
    const next = await repo.addToSetlist('warm', { pieceId: c });
    expect(next.setlists.find((s) => s.id === 'warm')?.pieceIds).toEqual([a, b, c]);
    expect(await idsOf('warm')).toEqual([a, b, c]);
    expect(await idsOf('gig')).toEqual([c]);
    expect(changes.descriptions.at(-1)).toBe("Add 'Gamma' to setlist 'Warm-ups'");
  });

  it('removes one piece by id, and a device that still shows it cannot bring it back by adding another', async () => {
    const { a, b } = await threePieces();
    await repo.addToSetlist('warm', { pieceId: b });
    const left = await repo.removeFromSetlist('warm', a);
    expect(left.setlists.find((s) => s.id === 'warm')?.pieceIds).toEqual([b]);
    expect(changes.descriptions.at(-1)).toBe("Remove 'Alpha' from setlist 'Warm-ups'");
    await repo.addToSetlist('gig', { pieceId: b });
    expect(await idsOf('warm')).toEqual([b]);
  });

  it('writes nothing when the piece is already there, or already gone', async () => {
    const { a, b } = await threePieces();
    const writes = changes.descriptions.length;
    await repo.addToSetlist('warm', { pieceId: a });
    await repo.removeFromSetlist('warm', b);
    await repo.removeFromSetlist('vanished', b);
    expect(changes.descriptions).toHaveLength(writes);
    expect(await idsOf('warm')).toEqual([a]);
  });

  it('refuses a piece that does not exist and a setlist that is not there, and writes nothing', async () => {
    const { a } = await threePieces();
    const writes = changes.descriptions.length;
    await expect(repo.addToSetlist('warm', { pieceId: Slug.parse('nope') })).rejects.toThrow(
      /Unknown piece/,
    );
    await expect(repo.addToSetlist('vanished', { pieceId: a })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(repo.addToSetlist('warm', { id: a })).rejects.toThrow();
    expect(changes.descriptions).toHaveLength(writes);
    expect(await idsOf('warm')).toEqual([a]);
  });
});
