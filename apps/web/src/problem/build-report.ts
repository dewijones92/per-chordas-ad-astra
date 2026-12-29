import {
  MAX_PROBLEM_BYTES,
  MAX_PROBLEM_EVENTS,
  MAX_PROBLEM_MARKS,
  MAX_PROBLEM_SAMPLES,
  PROBLEM_APP,
  PROBLEM_KIND,
  safeLine,
  type ProblemDevice,
  type ProblemEvent,
  type ProblemMark,
  type ProblemReport,
  type ProblemSample,
  type StoppedBy,
} from '@pcaa/shared';
import { BUILD_FULL_SHA, BUILD_SHORT_SHA } from '../sync/build-info.ts';
import { deviceLine } from './device-facts.ts';

export interface Recorded {
  installId: string;
  startedAt: number;
  stoppedAt: number;
  stoppedBy: StoppedBy;
  startedOn: string;
  marks: readonly ProblemMark[];
  events: readonly ProblemEvent[];
  droppedEvents: number;
  samples: readonly ProblemSample[];
  facts: ProblemDevice;
}

const SHARE_DROPPED_AT_A_TIME = 0.2;

function lengthOf(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}

function dropouts(samples: readonly ProblemSample[]): string {
  const counts = new Map<number, { first: number; last: number }>();
  for (const [i, { sounds }] of samples.entries())
    for (const { opened, playback } of sounds) {
      const events = typeof playback === 'string' ? undefined : playback['underrunEvents'];
      if (events === undefined) continue;
      const first = counts.get(opened)?.first ?? (i === 0 ? events : 0);
      counts.set(opened, { first, last: events });
    }
  if (counts.size === 0) return 'dropouts not counted by this browser';
  const total = [...counts.values()].reduce((sum, { first, last }) => sum + last - first, 0);
  return `${String(Math.max(0, total))} dropouts`;
}

export function summaryOf({ marks, samples, startedAt, stoppedAt }: Recorded): string {
  const players = samples.flatMap((sample) => sample.players);
  const latest = Math.max(0, ...players.map((player) => player.timerWorstLateMs));
  const past = players.reduce((sum, player) => sum + player.notesInThePast, 0);
  const ceiling = players.reduce((sum, player) => sum + (player.ceilingReached ?? 0), 0);
  return [
    `Sound recording of ${lengthOf(stoppedAt - startedAt)}: ${String(marks.length)} × “it crackled now”`,
    dropouts(samples),
    `note timer up to ${String(latest)} ms late`,
    `${String(past)} notes too late`,
    `${String(ceiling)} × at full strength`,
  ].join(', ');
}

export function reportOf(recorded: Recorded): ProblemReport {
  const { marks, events, samples, facts } = recorded;
  const kept = events.slice(-MAX_PROBLEM_EVENTS);
  return {
    app: PROBLEM_APP,
    kind: PROBLEM_KIND,
    appVersion: `piano ${BUILD_SHORT_SHA}`,
    gitCommit: BUILD_FULL_SHA === '' ? 'unknown' : BUILD_FULL_SHA,
    message: summaryOf(recorded),
    device: safeLine(deviceLine(facts)),
    installId: recorded.installId,
    startedAt: new Date(recorded.startedAt).toISOString(),
    stoppedAt: new Date(recorded.stoppedAt).toISOString(),
    stoppedBy: recorded.stoppedBy,
    startedOn: safeLine(recorded.startedOn),
    marks: marks.slice(0, MAX_PROBLEM_MARKS),
    droppedEvents: recorded.droppedEvents + events.length - kept.length,
    facts: { ...facts, userAgent: safeLine(facts.userAgent) },
    events: kept.map((event) => ({ ...event, message: safeLine(event.message) })),
    samples: samples.slice(0, MAX_PROBLEM_SAMPLES),
  };
}

const bytesIn = (text: string): number => new TextEncoder().encode(text).length;

export function bodyOf(report: ProblemReport, maxBytes = MAX_PROBLEM_BYTES): string {
  let sent = report;
  let body = JSON.stringify(sent);
  while (sent.events.length > 0 && bytesIn(body) > maxBytes) {
    const dropped = Math.ceil(sent.events.length * SHARE_DROPPED_AT_A_TIME);
    sent = {
      ...sent,
      events: sent.events.slice(dropped),
      droppedEvents: sent.droppedEvents + dropped,
    };
    body = JSON.stringify(sent);
  }
  return body;
}
