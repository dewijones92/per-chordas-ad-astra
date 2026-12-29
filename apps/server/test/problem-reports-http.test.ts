import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { PROBLEM_REPORT } from '@pcaa/fixtures';
import { MAX_PROBLEM_BYTES, PROBLEM_KEY_HEADER } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { ReportSink } from '../src/reports/report-sink.ts';
import { DataRepo } from '../src/store/data-repo.ts';
import { ResumeStore } from '../src/store/resume-store.ts';
import { findFor, stubFetch } from './find-helpers.ts';
import { engineFor, silentLog, tempDir } from './helpers.ts';

const KEY = 'piano-20261229T100000Z-0f8fad5b';
const EMAIL = 'some.one@example.com';
const SINK = 'http://report-box.test:9140';

const stored = () =>
  new Response(JSON.stringify({ id: '20261229T100013-1a2b3c4d' }), { status: 202 });

describe('handing a problem report to the report box', () => {
  let cleanup: () => Promise<void>;
  let makeApp: (url: string) => ReturnType<typeof createApp>;
  let app: ReturnType<typeof createApp>;
  const sink = vi.fn<typeof fetch>();

  beforeEach(async () => {
    let dir: string;
    ({ path: dir, cleanup } = await tempDir());
    const data = join(dir, 'data');
    const sync = engineFor(data, '', { idleMs: 60_000 });
    await sync.init();
    const repo = new DataRepo({ dir: data, changes: sync, log: silentLog });
    makeApp = (url) =>
      createApp({
        repo,
        find: findFor(repo, stubFetch()),
        resume: new ResumeStore(data, silentLog),
        reports: new ReportSink({
          url,
          serverVersion: '0.1.7',
          log: silentLog,
          timeoutMs: 50,
          fetch: sink,
        }),
        sync,
        log: silentLog,
        version: '0.1.7',
        trustedCidrs: ['172.21.0.0/16'],
        ownerPerson: 'dewi',
        remoteAddress: () => '172.21.0.7',
      });
    app = makeApp(SINK);
    sink.mockReset();
    sink.mockImplementation(() => Promise.resolve(stored()));
  });
  afterEach(async () => cleanup());

  const send = (body: string, key: string | null = KEY, to = app) =>
    to.request('/api/problem-reports', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-email': EMAIL,
        ...(key === null ? {} : { [PROBLEM_KEY_HEADER]: key }),
      },
      body,
    });
  const why = async (res: Response) => ((await res.json()) as { error: string }).error;
  const handedOver = () => {
    const [url, init] = sink.mock.calls[0] ?? [];
    const packed = init?.body as Uint8Array;
    return {
      url: url instanceof URL ? url.href : '',
      headers: new Headers(init?.headers),
      text: gunzipSync(packed).toString('utf8'),
    };
  };

  it('passes it on gzipped, with the key of the phone, who sent it and the version of the server', async () => {
    const res = await send(JSON.stringify(PROBLEM_REPORT));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ id: '20261229T100013-1a2b3c4d' });
    const { url, headers, text } = handedOver();
    expect(url).toBe(`${SINK}/ingest/gz`);
    expect(headers.get('x-totum-report-key')).toBe(KEY);
    expect(JSON.parse(text)).toEqual({
      ...PROBLEM_REPORT,
      person: 'some.one',
      serverVersion: '0.1.7',
    });
  });

  it('never passes on an email address, neither from the gate nor from a line of the log', async () => {
    const events = [{ ...PROBLEM_REPORT.events[0], message: `signed in as ${EMAIL}` }];
    await send(JSON.stringify({ ...PROBLEM_REPORT, person: EMAIL, events }));
    const { text } = handedOver();
    expect(text).not.toContain('@example.com');
    expect(text).toContain('signed in as [email]');
  });

  it('refuses anything that is not a piano recording, so that nothing else can go this way', async () => {
    for (const body of [
      JSON.stringify({ ...PROBLEM_REPORT, kind: 'screen' }),
      JSON.stringify({ kind: 'crash' }),
      '{"cut": ',
    ])
      expect((await send(body)).status).toBeGreaterThanOrEqual(400);
    expect((await send(JSON.stringify(PROBLEM_REPORT), null)).status).toBe(400);
    expect((await send(JSON.stringify(PROBLEM_REPORT), 'totum-key')).status).toBe(400);
    expect(sink).not.toHaveBeenCalled();
  });

  it('refuses one that is too big before reading what is in it', async () => {
    const res = await send(`{"pad":"${'x'.repeat(MAX_PROBLEM_BYTES)}"}`);
    expect(res.status).toBe(413);
    expect(await why(res)).toBe('The recording is too big to send');
    expect(sink).not.toHaveBeenCalled();
  });

  it('says so when the box cannot be reached, or does not answer in time', async () => {
    sink.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    const down = await send(JSON.stringify(PROBLEM_REPORT));
    expect([down.status, await why(down)]).toEqual([
      502,
      'The server could not reach the report box',
    ]);
    sink.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('timed out'));
          });
        }),
    );
    expect((await send(JSON.stringify(PROBLEM_REPORT))).status).toBe(502);
  });

  it.each([
    [503, 503, 'The report box is full or busy; try again later'],
    [507, 503, 'The report box is full or busy; try again later'],
    [400, 502, 'The report box did not take the recording'],
    [200, 502, 'The report box did not take the recording'],
  ])('turns an answer of %i into %i', async (answered, status, message) => {
    sink.mockResolvedValueOnce(new Response('{}', { status: answered }));
    const res = await send(JSON.stringify(PROBLEM_REPORT));
    expect([res.status, await why(res)]).toEqual([status, message]);
  });

  it('does not believe a yes without an id', async () => {
    sink.mockResolvedValueOnce(new Response('<html>', { status: 202 }));
    expect((await send(JSON.stringify(PROBLEM_REPORT))).status).toBe(502);
  });

  it('tells the page whether there is a report box, and takes nothing when there is none', async () => {
    expect(await (await app.request('/api/problem-reports')).json()).toEqual({ on: true });
    const without = makeApp('');
    expect(await (await without.request('/api/problem-reports')).json()).toEqual({ on: false });
    expect((await send(JSON.stringify(PROBLEM_REPORT), KEY, without)).status).toBe(404);
    expect(sink).not.toHaveBeenCalled();
  });
});
