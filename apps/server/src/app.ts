import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import {
  contentTypeFor,
  FileName,
  FindImportRequest,
  MAX_PROBLEM_BYTES,
  NewPracticeSession,
  ownLibrary,
  personFromEmail,
  PROBLEM_KEY_HEADER,
  ProblemReport,
  ProblemReportKey,
  readUploadBytes,
  Slug,
  zipLibrary,
  type Health,
  type ProblemReportsState,
  type SyncStatus,
} from '@pcaa/shared';
import { Hono, type Context } from 'hono';
import { ZodError } from 'zod';
import type { FindService } from './find/service.ts';
import { UpstreamError } from './find/polite-fetch.ts';
import { isTrusted } from './http/ip.ts';
import { serveFile } from './http/serve-file.ts';
import type { Logger } from './log.ts';
import { PERSON_HEADER, personOf, pieceFor, type Person } from './person.ts';
import { ReportSinkError, type ReportSink } from './reports/report-sink.ts';
import type { ResumeStore } from './store/resume-store.ts';
import {
  ChangedElsewhereError,
  InvalidDataError,
  NotFoundError,
  RejectedError,
  type DataRepo,
} from './store/data-repo.ts';

export interface SyncControl {
  status(): SyncStatus;
  flush(reason: string): Promise<SyncStatus>;
  pullIfDue(reason: string): void;
}

export interface AppDeps {
  repo: DataRepo;
  find: FindService;
  resume: ResumeStore;
  reports?: ReportSink;
  sync: SyncControl;
  log: Logger;
  version: string;
  trustedCidrs: readonly string[];
  ownerPerson?: string;
  staticDir?: string;
  remoteAddress?: (c: Context) => string | undefined;
}

function remoteFromConnInfo(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}

function uploadFrom(c: Context): { name: string; body: ReadableStream<Uint8Array> } {
  const header = c.req.header('x-file-name');
  if (!header) throw new RejectedError('Missing the X-File-Name header');
  const body = c.req.raw.body;
  if (!body) throw new RejectedError('The upload was empty');
  let name: string;
  try {
    name = decodeURIComponent(header);
  } catch {
    throw new RejectedError('X-File-Name must be URI-encoded');
  }
  return { name, body };
}

class TooBigError extends Error {}

async function jsonUpTo(c: Context, maxBytes: number): Promise<unknown> {
  const { body } = c.req.raw;
  if (!body) throw new RejectedError('The upload was empty');
  const bytes = await readUploadBytes(body, {
    maxBytes,
    tooLarge: () => new TooBigError('The recording is too big to send'),
  });
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RejectedError('The recording is not valid JSON');
  }
}

export function createApp(deps: AppDeps): Hono {
  const { repo, sync, log } = deps;
  const remoteAddress = deps.remoteAddress ?? remoteFromConnInfo;
  const app = new Hono();

  app.use('*', async (c, next) => {
    const started = performance.now();
    await next();
    const ms = Math.round(performance.now() - started);
    const entry = {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms,
      person: personFromEmail(c.req.header(PERSON_HEADER)),
    };
    if (c.res.status >= 500) log.error(entry, 'dewidebug http request');
    else if (c.req.path.startsWith('/api/')) log.info(entry, 'dewidebug http request');
    else log.debug(entry, 'dewidebug http request');
  });

  app.get('/healthz', (c) => {
    const health: Health = { ok: true, version: deps.version, sync: sync.status() };
    return c.json(health);
  });

  app.use('*', async (c, next) => {
    const ip = remoteAddress(c as Context);
    if (!isTrusted(ip, deps.trustedCidrs)) {
      log.warn(
        { ip, path: c.req.path },
        'dewidebug http refused: caller is not on a trusted network',
      );
      return c.json({ error: 'Forbidden' }, 403);
    }
    await next();
    return undefined;
  });

  app.onError((error, c) => {
    if (error instanceof ZodError) {
      return c.json({ error: 'Invalid request', issues: error.issues }, 400);
    }
    if (error instanceof RejectedError) return c.json({ error: error.message }, 422);
    if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
    if (error instanceof ChangedElsewhereError) {
      return c.json({ error: error.message, current: error.current }, 409);
    }
    if (error instanceof TooBigError) return c.json({ error: error.message }, 413);
    if (error instanceof ReportSinkError) return c.json({ error: error.message }, error.status);
    if (error instanceof UpstreamError) {
      log.warn({ err: error, path: c.req.path }, 'dewidebug http upstream site failed');
      return c.json({ error: error.message }, 502);
    }
    if (error instanceof InvalidDataError) {
      log.error({ err: error }, 'dewidebug http data file failed validation');
      return c.json({ error: 'A data file is invalid; see the server log' }, 500);
    }
    log.error({ err: error, path: c.req.path }, 'dewidebug http unhandled error');
    return c.json({ error: 'Internal error' }, 500);
  });

  const api = new Hono();
  let warnedNoEmail = false;

  api.use('*', async (c, next) => {
    const method = c.req.method;
    const hasBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
    const isUpload = c.req.header('x-file-name') !== undefined;
    const isFlush = c.req.path.endsWith('/sync/flush');
    const type = c.req.header('content-type') ?? '';
    if (hasBody && !isUpload && !isFlush && !type.toLowerCase().startsWith('application/json')) {
      log.warn({ method, path: c.req.path, type }, 'dewidebug http refused: body is not JSON');
      return c.json({ error: 'Send JSON (Content-Type: application/json)' }, 415);
    }
    await next();
    const email = c.req.header(PERSON_HEADER);
    if (deps.ownerPerson && email === undefined && !warnedNoEmail) {
      warnedNoEmail = true;
      log.warn(
        { path: c.req.path },
        'dewidebug people: OWNER_PERSON is set but a request came with no email; it counts as the owner (is the nginx header missing?)',
      );
    }
    c.res.headers.set('X-Person', personFromEmail(email) ?? '');
    return undefined;
  });
  const slug = (c: Context) => Slug.parse(c.req.param('id'));
  const person = (c: Context): Person =>
    personOf(c.req.header(PERSON_HEADER), deps.ownerPerson ?? '');
  const file = (c: Context) => FileName.parse(c.req.param('file'));

  api.get('/pieces', async (c) => {
    const pieces = await repo.listPieces();
    sync.pullIfDue('library opened');
    return c.json(pieces.map((piece) => pieceFor(person(c), piece)));
  });
  api.post('/pieces', async (c) => c.json(await repo.createPiece(await c.req.json()), 201));
  api.get('/pieces/:id', async (c) => c.json(pieceFor(person(c), await repo.getPiece(slug(c)))));
  api.patch('/pieces/:id', async (c) =>
    c.json(pieceFor(person(c), await repo.updatePiece(slug(c), await c.req.json()))),
  );
  api.post('/pieces/:id/bookmarks', async (c) =>
    c.json(await repo.putBookmark(slug(c), await c.req.json(), person(c))),
  );
  api.delete('/pieces/:id/bookmarks/:bookmark', async (c) =>
    c.json(await repo.removeBookmark(slug(c), c.req.param('bookmark'), person(c))),
  );
  api.put('/pieces/:id/page-bars/:file/:page', async (c) =>
    c.json(
      await repo.putPageBars(
        slug(c),
        file(c),
        Number(c.req.param('page')),
        await c.req.json(),
        person(c),
      ),
    ),
  );
  api.put('/pieces/:id/bookmarks/:bookmark/target', async (c) =>
    c.json(
      await repo.putBookmarkTarget(slug(c), c.req.param('bookmark'), await c.req.json(), person(c)),
    ),
  );
  api.put('/pieces/:id/bookmarks/:bookmark/best', async (c) =>
    c.json(
      await repo.putBookmarkBest(slug(c), c.req.param('bookmark'), await c.req.json(), person(c)),
    ),
  );
  api.delete('/pieces/:id', async (c) => {
    const id = slug(c);
    await repo.deletePiece(id);
    try {
      await deps.resume.forgetPiece(id);
    } catch (error) {
      log.error(
        { err: error, id },
        'dewidebug piece deleted but its resume state could not be pruned; a device that opens it forgets it later',
      );
    }
    return c.body(null, 204);
  });

  api.post('/pieces/:id/scores', async (c) => {
    const { name, body } = uploadFrom(c);
    return c.json(await repo.addScore(slug(c), name, body), 201);
  });
  api.post('/pieces/:id/tracks', async (c) => {
    const { name, body } = uploadFrom(c);
    return c.json(await repo.addTrack(slug(c), name, body), 201);
  });
  api.post('/pieces/:id/music', async (c) => {
    const { name, body } = uploadFrom(c);
    return c.json(await repo.addMusic(slug(c), name, body), 201);
  });
  api.get('/pieces/:id/files/:file', async (c) => {
    const id = slug(c);
    const name = file(c);
    return serveFile(c, await repo.filePath(id, name), name);
  });
  api.delete('/pieces/:id/files/:file', async (c) =>
    c.json(pieceFor(person(c), await repo.removeFile(slug(c), file(c)))),
  );

  api.get('/pieces/:id/annotations/:file', async (c) =>
    c.json(await repo.getAnnotations(slug(c), file(c))),
  );
  api.patch('/pieces/:id/annotations/:file', async (c) =>
    c.json(await repo.changeAnnotations(slug(c), file(c), await c.req.json())),
  );
  api.get('/pieces/:id/annotations/:file/falling', async (c) =>
    c.json(await repo.getFallingDrawings(slug(c), file(c))),
  );
  api.patch('/pieces/:id/annotations/:file/falling', async (c) =>
    c.json(await repo.changeFallingDrawings(slug(c), file(c), await c.req.json())),
  );
  api.put('/pieces/:id/annotations/:file/turn', async (c) =>
    c.json(await repo.turnPage(slug(c), file(c), await c.req.json())),
  );
  api.post('/pieces/:id/annotations/:file/import', async (c) =>
    c.json(await repo.importPdfMarks(slug(c), file(c), await c.req.json())),
  );

  api.get('/pieces/:id/loops', async (c) => c.json(await repo.getLoops(slug(c))));
  api.get('/pieces/:id/fingering', async (c) => c.json(await repo.getFingering(slug(c))));
  api.put('/pieces/:id/fingering/:file', async (c) =>
    c.json(await repo.putFinger(slug(c), file(c), await c.req.json())),
  );
  api.get('/pieces/:id/hands', async (c) => c.json(await repo.getHands(slug(c))));
  api.put('/pieces/:id/hands/:file', async (c) =>
    c.json(await repo.putHands(slug(c), file(c), await c.req.json())),
  );
  api.get('/pieces/:id/hard-bits', async (c) => c.json(await repo.getHardBits(slug(c), person(c))));
  api.put('/pieces/:id/hard-bits/:file/:bit/best', async (c) =>
    c.json(
      await repo.putHardBitBest(
        slug(c),
        file(c),
        c.req.param('bit'),
        await c.req.json(),
        person(c),
      ),
    ),
  );
  api.put('/pieces/:id/hard-bits/:file/:bit/cold', async (c) =>
    c.json(
      await repo.putHardBitCold(
        slug(c),
        file(c),
        c.req.param('bit'),
        await c.req.json(),
        person(c),
      ),
    ),
  );
  api.put('/pieces/:id/hard-bits/:file', async (c) =>
    c.json(await repo.putFileHardBits(slug(c), file(c), await c.req.json(), person(c))),
  );
  api.delete('/pieces/:id/hard-bits/:file/:bit', async (c) =>
    c.json(await repo.removeHardBit(slug(c), file(c), c.req.param('bit'), person(c))),
  );
  api.post('/pieces/:id/loops/:file', async (c) =>
    c.json(await repo.putLoop(slug(c), file(c), await c.req.json())),
  );
  api.delete('/pieces/:id/loops/:file/:loop', async (c) =>
    c.json(await repo.removeLoop(slug(c), file(c), c.req.param('loop'))),
  );

  api.get('/find', async (c) => c.json(await deps.find.search(c.req.query('q') ?? '')));
  api.get('/find/file', async (c) => {
    const url = c.req.query('url') ?? '';
    if (url.length > 2000) throw new RejectedError('That address is too long');
    const { bytes, name } = await deps.find.music(url);
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
      'content-type': contentTypeFor(name),
      'cache-control': 'private, max-age=600',
    });
  });
  api.post('/find/import', async (c) =>
    c.json(await deps.find.importScore(FindImportRequest.parse(await c.req.json()).result), 201),
  );

  api.get('/setlists', async (c) => c.json(await repo.getSetlists()));
  api.put('/setlists', async (c) => c.json(await repo.putSetlists(await c.req.json())));
  api.post('/setlists/:setlist/pieces', async (c) =>
    c.json(await repo.addToSetlist(c.req.param('setlist'), await c.req.json())),
  );
  api.delete('/setlists/:setlist/pieces/:id', async (c) =>
    c.json(await repo.removeFromSetlist(c.req.param('setlist'), slug(c))),
  );

  api.get('/settings', async (c) => c.json(await repo.getSettings()));
  api.put('/settings/metronome', async (c) => c.json(await repo.putMetronome(await c.req.json())));

  api.get('/today', async (c) => c.json(await repo.getTodayFacts(person(c))));

  api.get('/sessions', async (c) => {
    const pieceId = c.req.query('pieceId');
    return c.json(
      await repo.listSessions(pieceId ? { pieceId: Slug.parse(pieceId) } : {}, person(c)),
    );
  });
  api.post('/sessions', async (c) =>
    c.json(await repo.addSession(NewPracticeSession.parse(await c.req.json()), person(c)), 201),
  );

  api.get('/bests', async (c) => {
    const pieceId = c.req.query('pieceId');
    return c.json(await repo.listBests(pieceId ? { pieceId: Slug.parse(pieceId) } : {}, person(c)));
  });

  api.get('/resume', async (c) => c.json(await deps.resume.get(person(c))));
  api.get('/library.zip', async (c) => {
    const who = person(c);
    const entries = ownLibrary(who, await repo.libraryEntries(), await deps.resume.get(who));
    const zip = zipLibrary(entries);
    const name = `per-chordas-ad-astra-${who.key ?? 'library'}-${new Date().toISOString().slice(0, 10)}.zip`;
    log.info(
      { person: who.key, owner: who.owner, files: entries.length, bytes: zip.byteLength, name },
      'dewidebug library zip sent',
    );
    return c.body(zip as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${name}"`,
    });
  });
  api.put('/resume', async (c) => {
    const who = person(c);
    const claimed = c.req.header('x-resume-person');
    if (claimed !== undefined && claimed !== (who.key ?? '')) {
      log.warn(
        { claimed, person: who.key },
        'dewidebug resume push refused: cache of someone else',
      );
      return c.json({ error: 'This browser cache belongs to someone else' }, 409);
    }
    return c.json(await deps.resume.merge(await c.req.json(), who));
  });

  api.delete('/resume/pieces/:id', async (c) => {
    const id = slug(c);
    if (await repo.pieceExists(id)) {
      log.warn({ id }, 'dewidebug resume forget refused: the piece still exists');
      throw new RejectedError(`Piece ${id} still exists`);
    }
    await deps.resume.forgetPiece(id);
    return c.body(null, 204);
  });

  api.get('/problem-reports', (c) => {
    const state: ProblemReportsState = { on: deps.reports?.on ?? false };
    return c.json(state);
  });
  api.post('/problem-reports', async (c) => {
    if (!deps.reports?.on) throw new NotFoundError('The report box');
    const key = ProblemReportKey.parse(c.req.header(PROBLEM_KEY_HEADER));
    const report = ProblemReport.parse(await jsonUpTo(c, MAX_PROBLEM_BYTES));
    return c.json(await deps.reports.forward(report, key, person(c).key), 202);
  });

  api.get('/sync', (c) => c.json(sync.status()));
  api.post('/sync/flush', async (c) => c.json(await sync.flush(c.req.query('reason') ?? 'client')));

  api.all('*', (c) => c.json({ error: 'No such API route' }, 404));
  app.route('/api', api);

  if (deps.staticDir) {
    const root = deps.staticDir;
    app.use(
      '/assets/*',
      async (c, next) => {
        await next();
        if (c.res.status === 200) c.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
      serveStatic({ root }),
    );
    for (const path of ['/sw.js', '/manifest.webmanifest']) {
      app.use(path, async (c, next) => {
        await next();
        c.header('Cache-Control', 'no-cache');
      });
    }
    app.use('*', serveStatic({ root }));
    app.get('*', async (c) => {
      const html = await readFile(join(root, 'index.html'), 'utf8');
      c.header('Cache-Control', 'no-cache');
      return c.html(html);
    });
  }

  return app;
}
