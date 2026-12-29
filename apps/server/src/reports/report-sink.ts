import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import {
  ProblemReceipt,
  type PersonKey,
  type ProblemReport,
  type ProblemReportKey,
} from '@pcaa/shared';
import type { Logger } from '../log.ts';

const pack = promisify(gzip);

const SINK_KEY_HEADER = 'X-Totum-Report-Key';
const ASK_LATER = new Set([429, 503, 507]);
const TIMEOUT_MS = 20_000;

export class ReportSinkError extends Error {
  constructor(
    readonly status: 502 | 503,
    message: string,
  ) {
    super(message);
    this.name = 'ReportSinkError';
  }
}

export interface ReportSinkOptions {
  url: string;
  serverVersion: string;
  log: Logger;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class ReportSink {
  constructor(private readonly options: ReportSinkOptions) {}

  get on(): boolean {
    return this.options.url !== '';
  }

  async forward(
    report: ProblemReport,
    key: ProblemReportKey,
    person: PersonKey | null,
  ): Promise<ProblemReceipt> {
    const { log, serverVersion } = this.options;
    const body = JSON.stringify({ ...report, person, serverVersion });
    const packed = await pack(body);
    const answer = await this.post(packed, key);
    if (answer.status !== 202) {
      await answer.body?.cancel();
      log.warn(
        { key, status: answer.status },
        'dewidebug problem report refused by the report box',
      );
      if (ASK_LATER.has(answer.status))
        throw new ReportSinkError(503, 'The report box is full or busy; try again later');
      throw new ReportSinkError(502, 'The report box did not take the recording');
    }
    const receipt = ProblemReceipt.safeParse(await answer.json().catch(() => null));
    if (!receipt.success) {
      log.warn({ key }, 'dewidebug problem report answered without an id');
      throw new ReportSinkError(502, 'The report box did not take the recording');
    }
    log.info(
      { key, id: receipt.data.id, person, bytes: body.length, packed: packed.byteLength },
      'dewidebug problem report handed over',
    );
    return receipt.data;
  }

  private async post(packed: Uint8Array<ArrayBuffer>, key: string): Promise<Response> {
    const { url, log, timeoutMs = TIMEOUT_MS } = this.options;
    try {
      return await (this.options.fetch ?? fetch)(new URL('/ingest/gz', url), {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'content-type': 'application/gzip', [SINK_KEY_HEADER]: key },
        body: packed,
      });
    } catch (error) {
      log.warn({ key, err: error }, 'dewidebug problem report could not reach the report box');
      throw new ReportSinkError(502, 'The server could not reach the report box');
    }
  }
}
