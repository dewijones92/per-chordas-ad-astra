import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';

export const REPORT_STUB_MODES = ['ok', 'down', 'answer-lost'] as const;
export type ReportStubMode = (typeof REPORT_STUB_MODES)[number];

export interface ReportStubState {
  kept: { key: string; id: string; report: unknown }[];
  asked: string[];
}

export interface ReportStub {
  origin: string;
  server: Server;
}

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

export async function startReportStub(): Promise<ReportStub> {
  let state: ReportStubState = { kept: [], asked: [] };
  let mode: ReportStubMode = 'ok';

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    const answer = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const take = async () => {
      const body = await bodyOf(req);
      if (url.pathname === '/__reports') {
        answer(200, state);
        return;
      }
      if (url.pathname === '/__start') {
        state = { kept: [], asked: [] };
        mode = REPORT_STUB_MODES.find((known) => known === url.searchParams.get('mode')) ?? 'ok';
        answer(200, { mode });
        return;
      }
      if (url.pathname === '/__mode') {
        mode = REPORT_STUB_MODES.find((known) => known === url.searchParams.get('mode')) ?? 'ok';
        answer(200, { mode });
        return;
      }
      const key = req.headers['x-totum-report-key'];
      if (req.method !== 'POST' || url.pathname !== '/ingest/gz' || typeof key !== 'string') {
        answer(404, { error: 'the stand-in report box does not know this' });
        return;
      }
      state.asked.push(key);
      if (mode === 'down') {
        req.socket.destroy();
        return;
      }
      const known = state.kept.find((one) => one.key === key);
      const id = known?.id ?? `stand-in-${String(state.kept.length + 1)}`;
      if (!known) {
        const report: unknown = JSON.parse(gunzipSync(body).toString('utf8'));
        state.kept.push({ key, id, report });
      }
      if (mode === 'answer-lost') req.socket.destroy();
      else answer(202, { id });
    };
    take().catch((error: unknown) => {
      console.error('dewidebug e2e report stand-in failed', error);
      if (!res.headersSent) answer(500, { error: String(error) });
    });
  });
  const origin = await new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}`);
    });
  });
  return { origin, server };
}
