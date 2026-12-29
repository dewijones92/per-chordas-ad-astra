import { ProblemReport, ProblemReportKey, type ProblemReceipt } from '@pcaa/shared';
import { PROBLEM_REPORT } from '@pcaa/fixtures';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyOf, reportOf, summaryOf } from '../src/problem/build-report.ts';
import { AppLog } from '../src/problem/log-lines.ts';
import { MAX_RECORDING_MS, ProblemRecorder } from '../src/problem/recorder.ts';
import { ReportBox } from '../src/problem/report-box.ts';
import { ReportQueue } from '../src/problem/report-queue.ts';
import { FIRST_RETRY_MS, LONGEST_RETRY_MS } from '../src/problem/retry.ts';
import { MemoryFileStore } from '../src/storage/idb-store.ts';
import { strings } from '../src/strings.ts';

const DEVICE = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REPORT = ProblemReport.parse(PROBLEM_REPORT);

const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

function recorderWith(send: (key: string, body: string) => Promise<ProblemReceipt>) {
  const log = new AppLog();
  const store = new MemoryFileStore();
  const sent = vi.fn(send);
  const queue = new ReportQueue(store, sent);
  const recorder = new ProblemRecorder(log, queue, () => DEVICE);
  const report = (call = 0) =>
    ProblemReport.parse(JSON.parse(sent.mock.calls[call]?.[1] ?? 'null') as unknown);
  return { log, store, sent, queue, recorder, report };
}

const took = () => Promise.resolve({ id: 'r-1' });
const noNetwork = () => Promise.reject(new TypeError('Failed to fetch'));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a recording of a problem', () => {
  it('has the log from before it, what came after, the marks and a measurement each second', async () => {
    const { log, recorder, sent, report } = recorderWith(took);
    log.say('info', 'dewidebug before the button');
    recorder.start();
    expect(recorder.now()).toMatchObject({ kind: 'recording', marks: 0 });
    await vi.advanceTimersByTimeAsync(2000);
    recorder.mark();
    expect(recorder.now()).toMatchObject({ marks: 1 });
    window.dispatchEvent(
      new ErrorEvent('error', { message: 'it broke for dewi@example.com', error: new Error('x') }),
    );
    log.say('info', 'dewidebug asked https://example.com/a?token=abc');
    await vi.advanceTimersByTimeAsync(1000);
    await recorder.stop('person');
    expect(recorder.now()).toEqual({ kind: 'sent', stoppedBy: 'person', id: 'r-1' });

    expect(ProblemReportKey.safeParse(sent.mock.calls[0]?.[0]).success).toBe(true);
    const body = report();
    expect(body).toMatchObject({ stoppedBy: 'person', installId: DEVICE, startedOn: '/' });
    expect(body.marks.map(({ atMs }) => atMs)).toEqual([2000]);
    expect(body.samples.length).toBeGreaterThanOrEqual(3);
    const lines = body.events.map(({ tag, message }) => `${tag} ${message}`).join('\n');
    expect(lines).toContain('info dewidebug before the button');
    expect(lines).toContain('mark it crackled now');
    expect(lines).toContain('crash it broke for [email]');
    expect(lines).toContain('https://example.com/a?[removed]');
    expect(sent.mock.calls[0]?.[1]).not.toContain('abc');

    log.say('info', 'dewidebug after the end');
    expect(sent).toHaveBeenCalledOnce();
  });

  it('stops by itself at the limit, keeps what it has and says so', async () => {
    const { recorder, report } = recorderWith(took);
    recorder.start();
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS + 10);
    expect(recorder.now()).toEqual({ kind: 'sent', stoppedBy: 'time-limit', id: 'r-1' });
    expect(report().samples.length).toBeGreaterThan(500);
  });

  it('is kept when the page closes, and as a draft when the page is hidden', async () => {
    const { recorder, store } = recorderWith(noNetwork);
    recorder.start();
    await vi.advanceTimersByTimeAsync(1000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(await store.list([])).toHaveLength(1);
    expect(recorder.now().kind).toBe('recording');
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(recorder.now()).toMatchObject({ kind: 'waiting', stoppedBy: 'page-closed' });
    expect(await store.list([])).toHaveLength(1);
  });

  it.each(['person', 'time-limit', 'page-closed'] as const)(
    'stopped by %s arrives when the page goes away before it is written down',
    async (stoppedBy) => {
      const { recorder, store, sent } = recorderWith(took);
      vi.spyOn(store, 'writeText').mockReturnValue(new Promise(() => undefined));
      recorder.start();
      await vi.advanceTimersByTimeAsync(1000);
      void recorder.stop(stoppedBy);
      await vi.advanceTimersByTimeAsync(0);
      expect(sent).not.toHaveBeenCalled();
      const next = recorderWith(took);
      await next.queue.sendAll();
      expect(next.report()).toMatchObject({ stoppedBy, installId: DEVICE });
    },
  );

  it('that could not be sent changes to sent as soon as a later try works', async () => {
    let online = false;
    const { recorder, queue, sent } = recorderWith(() => (online ? took() : noNetwork()));
    recorder.start();
    await recorder.stop('person');
    expect(recorder.now().kind).toBe('waiting');
    online = true;
    await queue.sendAll();
    expect(recorder.now()).toMatchObject({ kind: 'sent', id: 'r-1' });
    expect(sent.mock.calls[1]).toEqual(sent.mock.calls[0]);
    recorder.close();
    expect(recorder.now().kind).toBe('idle');
  });

  it('waiting on the device goes from the screen when it is thrown away', async () => {
    const { recorder, queue } = recorderWith(noNetwork);
    recorder.start();
    await recorder.stop('person');
    await queue.throwAway();
    expect(recorder.now().kind).toBe('idle');
  });
});

describe('the report itself', () => {
  const recorded = {
    ...REPORT,
    startedAt: Date.parse(REPORT.startedAt),
    stoppedAt: Date.parse(REPORT.stoppedAt),
  };

  it('says in one line what was seen', () => {
    const sample = REPORT.samples[0];
    const sound = sample?.sounds[0];
    if (!sample || !sound) throw new Error('the fixture lost its sample');
    const later = {
      ...sample,
      sounds: [
        { ...sound, playback: { underrunEvents: 6 } },
        { ...sound, opened: 9, playback: { underrunEvents: 1 } },
      ],
    };
    expect(summaryOf({ ...recorded, samples: [sample, later] })).toBe(
      'Sound recording of 0:12: 1 × “it crackled now”, 5 dropouts, note timer up to 0 ms late, 0 notes too late, 0 × at full strength',
    );
    expect(summaryOf({ ...recorded, samples: [] })).toContain('dropouts not counted');
  });

  it('drops its oldest lines when it is too big, and counts them', () => {
    const events = Array.from({ length: 100 }, (_, i) => ({
      at: REPORT.startedAt,
      tag: 'info',
      message: `line ${String(i)} ${'x'.repeat(90)}`,
    }));
    const body = bodyOf(reportOf({ ...recorded, events, droppedEvents: 3 }), 9000);
    const small = ProblemReport.parse(JSON.parse(body) as unknown);
    expect(body.length).toBeLessThanOrEqual(9000);
    expect(small.events.at(-1)?.message).toContain('line 99');
    expect(small.droppedEvents).toBe(103 - small.events.length);
  });
});

describe('asking whether there is a report box', () => {
  it('asks until it is answered, and remembers the answer for a start without a network', async () => {
    const ask = vi.fn<() => Promise<{ on: boolean }>>().mockRejectedValueOnce(new Error('offline'));
    ask.mockResolvedValue({ on: true });
    const box = new ReportBox(ask);
    await box.ask();
    expect(box.isOn()).toBe(false);
    await box.ask();
    await box.ask();
    expect(box.isOn()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(new ReportBox(noNetwork).isOn()).toBe(true);
    const off = new ReportBox(() => Promise.resolve({ on: false }));
    await off.ask();
    expect(new ReportBox(noNetwork).isOn()).toBe(false);
  });
});

describe('on the screen', () => {
  const answer = (path: string, sink: () => Response) =>
    path === '/api/problem-reports' ? sink() : Response.json({});

  async function open(on: boolean, sink = () => Response.json({ id: 'r-7' }, { status: 202 })) {
    vi.resetModules();
    const fetched = vi.fn((path: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST' ? answer(path, sink) : Response.json({ on }, { status: 200 }),
      ),
    );
    vi.stubGlobal('fetch', fetched);
    const { ProblemFloat } = await import('../src/problem/ProblemFloat.tsx');
    const { RecordProblem } = await import('../src/problem/RecordProblem.tsx');
    render(
      <>
        <RecordProblem />
        <ProblemFloat />
      </>,
    );
    await settle();
    return fetched;
  }

  it('shows nothing where the server has no report box', async () => {
    await open(false);
    expect(screen.queryByTestId('problem-start')).toBeNull();
    expect(screen.queryByTestId('problem-float')).toBeNull();
  });

  it('says what it collects, counts the marks, and gives the number of the report', async () => {
    await open(true);
    expect(screen.getByText(strings.problem.collects(10))).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('problem-record'));
    expect(screen.queryByTestId('problem-record')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(screen.getByTestId('problem-time')).toHaveTextContent('0:03');
    fireEvent.click(screen.getByTestId('problem-mark'));
    fireEvent.click(screen.getByTestId('problem-mark'));
    expect(screen.getByTestId('problem-mark')).toHaveTextContent(strings.problem.marked(2));
    fireEvent.click(screen.getByTestId('problem-stop'));
    await settle();
    expect(screen.getByTestId('problem-sent')).toHaveTextContent(strings.problem.sent('r-7'));
    fireEvent.click(screen.getByTestId('problem-close'));
    expect(screen.queryByTestId('problem-float')).toBeNull();
  });

  it('takes a sign-in page for a failure, keeps the recording and offers to send it again', async () => {
    let signedOut = true;
    await open(true, () =>
      signedOut
        ? new Response('<html>', { headers: { 'content-type': 'text/html' } })
        : Response.json({ id: 'r-8' }, { status: 202 }),
    );
    fireEvent.click(screen.getByTestId('problem-record'));
    fireEvent.click(screen.getByTestId('problem-stop'));
    await settle();
    expect(screen.getByTestId('problem-float')).toHaveTextContent(strings.problem.kept);
    expect(screen.getByTestId('problem-waiting')).toHaveTextContent(strings.problem.waiting(1));
    signedOut = false;
    const again = screen.getAllByTestId('problem-send-again')[0];
    if (!again) throw new Error('nothing to press');
    fireEvent.click(again);
    await settle();
    expect(screen.getByTestId('problem-sent')).toHaveTextContent(strings.problem.sent('r-8'));
    expect(screen.queryByTestId('problem-waiting')).toBeNull();
  });

  it('tries again by itself while the page is looked at, each time after a longer wait', async () => {
    let full = true;
    const fetched = await open(true, () =>
      full ? new Response(null, { status: 503 }) : Response.json({ id: 'r-9' }, { status: 202 }),
    );
    const tries = () => fetched.mock.calls.filter(([, init]) => init?.method === 'POST').length;
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    fireEvent.click(screen.getByTestId('problem-record'));
    fireEvent.click(screen.getByTestId('problem-stop'));
    await settle();
    expect(tries()).toBe(1);
    await wait(FIRST_RETRY_MS);
    expect(tries()).toBe(2);
    await wait(FIRST_RETRY_MS);
    expect(tries()).toBe(2);
    await wait(FIRST_RETRY_MS);
    expect(tries()).toBe(3);
    const eyes = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await wait(4 * FIRST_RETRY_MS);
    expect(tries()).toBe(3);
    eyes.mockRestore();
    full = false;
    await wait(8 * FIRST_RETRY_MS);
    expect(tries()).toBe(4);
    expect(screen.getByTestId('problem-sent')).toHaveTextContent(strings.problem.sent('r-9'));
    await wait(2 * LONGEST_RETRY_MS);
    expect(tries()).toBe(4);
  });

  it('does not call a recording safe that this device could not store', async () => {
    await open(true, () => new Response(null, { status: 503 }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    fireEvent.click(screen.getByTestId('problem-record'));
    fireEvent.click(screen.getByTestId('problem-stop'));
    await settle();
    for (const place of ['problem-float', 'problem-waiting'])
      expect(screen.getByTestId(place)).toHaveTextContent(strings.problem.notStored);
    expect(screen.queryByText(strings.problem.kept)).toBeNull();
  });
});
