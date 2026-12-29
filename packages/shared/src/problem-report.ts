import { z } from 'zod';
import { safeLine } from './problem-text.ts';

export const PROBLEM_APP = 'per-chordas-ad-astra';
export const PROBLEM_KIND = 'piano-recording';
export const NOT_SUPPORTED = 'not supported';

export const MAX_PROBLEM_BYTES = 6 * 1024 * 1024;
export const MAX_PROBLEM_EVENTS = 5_000;
export const MAX_PROBLEM_SAMPLES = 1_200;
export const MAX_PROBLEM_MARKS = 500;
export const MAX_SOUNDS_AT_ONCE = 8;

const MAX_SENT_CHARS = 20_000;

const Line = z.string().max(MAX_SENT_CHARS).transform(safeLine);
const Moment = z.iso.datetime();
const Count = z.int().min(0);

const orNotSupported = <T extends z.ZodType>(value: T) =>
  z.union([value, z.literal(NOT_SUPPORTED)]);

export const ProblemEvent = z.object({
  at: Moment,
  tag: z.string().regex(/^[a-z-]{1,20}$/),
  message: Line,
});
export type ProblemEvent = z.infer<typeof ProblemEvent>;

export const SOUND_NAMES = ['listen', 'play-along', 'metronome', 'tuner'] as const;
export const SoundName = z.enum(SOUND_NAMES);
export type SoundName = z.infer<typeof SoundName>;

export const SoundSample = z.object({
  sound: SoundName,
  opened: Count,
  state: z.string().max(20),
  sampleRate: z.number(),
  baseLatencyMs: orNotSupported(z.number()),
  outputLatencyMs: orNotSupported(z.number()),
  clockSeconds: z.number(),
  clockBehindMs: z.number().nullable(),
  playback: orNotSupported(z.record(z.string().max(40), z.number())),
});
export type SoundSample = z.infer<typeof SoundSample>;

export const PlayerSample = z.object({
  sound: SoundName,
  pieceId: z.string().max(200),
  version: z.string().max(300),
  playing: z.boolean(),
  position: z.number(),
  speed: z.number(),
  transpose: z.number(),
  voices: Count,
  nodes: Count,
  timerTicks: Count,
  timerWorstLateMs: z.number(),
  notesScheduled: Count,
  notesInThePast: Count,
  leastAheadMs: z.number().nullable(),
  loudest: z.number().nullable(),
  ceilingReached: Count.nullable(),
});
export type PlayerSample = z.infer<typeof PlayerSample>;

const Slow = z.object({ count: Count, longestMs: z.number() });
export type Slow = z.infer<typeof Slow>;

export const ProblemSample = z.object({
  atMs: z.number(),
  lateMs: z.number(),
  visible: z.boolean(),
  longTasks: orNotSupported(Slow),
  longFrames: orNotSupported(Slow),
  memoryMb: orNotSupported(z.number()),
  sounds: z.array(SoundSample).max(MAX_SOUNDS_AT_ONCE),
  players: z.array(PlayerSample).max(MAX_SOUNDS_AT_ONCE),
});
export type ProblemSample = z.infer<typeof ProblemSample>;

export const ProblemDevice = z.object({
  userAgent: Line,
  brave: z.boolean(),
  model: orNotSupported(z.string().max(80)),
  layout: z.string().max(20),
  installed: z.boolean(),
  language: z.string().max(40),
  screen: z.object({ width: z.number(), height: z.number() }),
  pixelRatio: z.number(),
  cores: orNotSupported(z.number()),
  memoryGb: orNotSupported(z.number()),
  battery: orNotSupported(z.object({ level: z.number(), charging: z.boolean() })),
  savesData: orNotSupported(z.boolean()),
  wantsLessMotion: z.boolean(),
});
export type ProblemDevice = z.infer<typeof ProblemDevice>;

export const ProblemMark = z.object({ at: Moment, atMs: z.number() });
export type ProblemMark = z.infer<typeof ProblemMark>;

export const StoppedBy = z.enum(['person', 'time-limit', 'page-closed']);
export type StoppedBy = z.infer<typeof StoppedBy>;

export const ProblemReport = z.object({
  app: z.literal(PROBLEM_APP),
  kind: z.literal(PROBLEM_KIND),
  appVersion: z.string().regex(/^piano [\w.+-]{1,60}$/),
  gitCommit: z.string().regex(/^(?:[0-9a-f]{7,40}|unknown)$/),
  message: Line,
  device: Line,
  installId: z.string().regex(/^[\w-]{8,64}$/),
  startedAt: Moment,
  stoppedAt: Moment,
  stoppedBy: StoppedBy,
  startedOn: Line,
  marks: z.array(ProblemMark).max(MAX_PROBLEM_MARKS),
  droppedEvents: Count,
  facts: ProblemDevice,
  events: z.array(ProblemEvent).max(MAX_PROBLEM_EVENTS),
  samples: z.array(ProblemSample).max(MAX_PROBLEM_SAMPLES),
});
export type ProblemReport = z.infer<typeof ProblemReport>;

export const PROBLEM_KEY_HEADER = 'x-problem-report-key';
export const ProblemReportKey = z.string().regex(/^piano-[A-Za-z0-9-]{8,80}$/);
export type ProblemReportKey = z.infer<typeof ProblemReportKey>;

export const ProblemReceipt = z.object({ id: z.string().regex(/^[\w.-]{1,80}$/) });
export type ProblemReceipt = z.infer<typeof ProblemReceipt>;

export const ProblemReportsState = z.object({ on: z.boolean() });
export type ProblemReportsState = z.infer<typeof ProblemReportsState>;
