import { useSyncExternalStore } from 'react';
import { askForReportBox, sendProblemReport } from '../api/client.ts';
import { IndexedDbFileStore } from '../storage/idb-store.ts';
import { appLog } from './log-lines.ts';
import { ProblemRecorder } from './recorder.ts';
import { ReportBox } from './report-box.ts';
import { ReportQueue } from './report-queue.ts';
import { Retry } from './retry.ts';

const REPORT_DB = 'pcaa-problem-reports-v1';
const INSTALL_KEY = 'pcaa.report-device.v1';

function installId(): string {
  const fresh = crypto.randomUUID();
  try {
    const known = localStorage.getItem(INSTALL_KEY);
    if (known !== null && /^[\w-]{8,64}$/.test(known)) return known;
    localStorage.setItem(INSTALL_KEY, fresh);
  } catch (error) {
    console.info('dewidebug problem recording could not remember this device', {
      error: String(error),
    });
  }
  return fresh;
}

const store = typeof indexedDB === 'undefined' ? null : new IndexedDbFileStore(REPORT_DB);
const queue = new ReportQueue(store, (key, body) => sendProblemReport(key, body));
const box = new ReportBox(() => askForReportBox());

export const recorder = new ProblemRecorder(appLog, queue, installId);

export const useRecorder = () => useSyncExternalStore(recorder.watch, recorder.now);
export const useWaitingReports = () => useSyncExternalStore(queue.watch, queue.now);
export const useReportBox = () => useSyncExternalStore(box.watch, box.isOn);

export function sendWaitingReports(): void {
  void queue.sendAll();
}

export function throwWaitingReportsAway(): void {
  void queue.throwAway();
}

async function catchUp(): Promise<void> {
  await box.ask();
  if (box.isOn() && recorder.now().kind !== 'recording') await queue.sendAll();
}

export function followReportBox(): () => void {
  const off = new AbortController();
  const { signal } = off;
  const lookAgain = async () => {
    if (document.visibilityState === 'visible') await catchUp();
  };
  const look = () => {
    void lookAgain();
  };
  const retry = new Retry(queue.now, lookAgain);
  const unwatch = queue.watch(retry.follow);
  window.addEventListener('online', look, { signal });
  document.addEventListener('visibilitychange', look, { signal });
  void catchUp();
  return () => {
    off.abort();
    unwatch();
    retry.stop();
  };
}
