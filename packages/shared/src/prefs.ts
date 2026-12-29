import { z } from 'zod';

export const MIN_BPM = 20;
export const MAX_BPM = 400;

export const Subdivision = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(8),
]);
export type Subdivision = z.infer<typeof Subdivision>;
export const PerBeat = z.union([z.literal('auto'), Subdivision]);
export type PerBeat = z.infer<typeof PerBeat>;
export const COUNT_IN_MAX_BEATS = 16;
export const LoopRange = z.object({
  from: z.int().min(0),
  to: z.int().min(0),
  fromBeat: z.int().min(0).max(63).optional(),
  toBeat: z.int().min(1).max(64).optional(),
});
export type LoopRange = z.infer<typeof LoopRange>;
export const CountIn = z.union([z.literal('bar'), z.int().min(0).max(COUNT_IN_MAX_BEATS)]);
export type CountIn = z.infer<typeof CountIn>;

export const METRONOME_SOUNDS = ['click', 'drums'] as const;
export const MetronomeSound = z.enum(METRONOME_SOUNDS);
export type MetronomeSound = z.infer<typeof MetronomeSound>;

export const GROOVES = ['rock', 'ballad', 'waltz', 'sixeight', 'swing', 'bossa'] as const;
export const Groove = z.enum(GROOVES);
export type Groove = z.infer<typeof Groove>;

export const SpeedTrainer = z.object({
  enabled: z.boolean(),
  stepBpm: z.number().min(1).max(1000),
  everyBars: z.number().min(1).max(1000),
  maxBpm: z.number().min(1).max(1000),
});
export type SpeedTrainer = z.infer<typeof SpeedTrainer>;
export const TRAINER_STEP_MIN = 1;
export const TRAINER_STEP_MAX = 40;
export const TRAINER_EVERY_MIN = 1;
export const TRAINER_EVERY_MAX = 64;
export const DEFAULT_SPEED_TRAINER: SpeedTrainer = {
  enabled: false,
  stepBpm: 5,
  everyBars: 4,
  maxBpm: 160,
};

const wholeWithin = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

export function clampTrainer(trainer: { [K in keyof SpeedTrainer]?: unknown }): SpeedTrainer {
  return {
    enabled: trainer.enabled === true,
    stepBpm: wholeWithin(
      trainer.stepBpm,
      TRAINER_STEP_MIN,
      TRAINER_STEP_MAX,
      DEFAULT_SPEED_TRAINER.stepBpm,
    ),
    everyBars: wholeWithin(
      trainer.everyBars,
      TRAINER_EVERY_MIN,
      TRAINER_EVERY_MAX,
      DEFAULT_SPEED_TRAINER.everyBars,
    ),
    maxBpm: wholeWithin(trainer.maxBpm, MIN_BPM, MAX_BPM, DEFAULT_SPEED_TRAINER.maxBpm),
  };
}

export const GAP_MIN_BARS = 1;
export const GAP_MAX_BARS = 16;
export const GapClick = z.object({
  enabled: z.boolean(),
  play: z.int().min(GAP_MIN_BARS).max(GAP_MAX_BARS),
  mute: z.int().min(GAP_MIN_BARS).max(GAP_MAX_BARS),
});
export type GapClick = z.infer<typeof GapClick>;
export const DEFAULT_GAP_CLICK: GapClick = { enabled: false, play: 2, mute: 2 };

export function gapSilent(bar: number, gap: GapClick): boolean {
  if (!gap.enabled) return false;
  const cycle = gap.play + gap.mute;
  return ((bar % cycle) + cycle) % cycle >= gap.play;
}

export const MetronomeSettings = z.object({
  bpm: z.number().min(MIN_BPM).max(MAX_BPM),
  beatsPerBar: z.int().min(1).max(32),
  subdivision: Subdivision,
  accentFirstBeat: z.boolean(),
  trainer: SpeedTrainer,
  sound: MetronomeSound.default('click'),
  groove: Groove.default('rock'),
  gap: GapClick.default(DEFAULT_GAP_CLICK),
});
export type MetronomeSettings = z.infer<typeof MetronomeSettings>;

export const SettingsFile = z.object({
  metronome: MetronomeSettings,
  updatedAt: z.iso.datetime(),
});
export type SettingsFile = z.infer<typeof SettingsFile>;

export const MetronomeSave = z.object({
  settings: MetronomeSettings,
  at: z.int().nonnegative(),
});
export type MetronomeSave = z.infer<typeof MetronomeSave>;

export const PIECE_VIEWS = ['score', 'split', 'notes'] as const;
export const PieceView = z.enum(PIECE_VIEWS);
export type PieceView = z.infer<typeof PieceView>;

export const INSTRUMENTS = ['piano', 'guitar'] as const;
export const Instrument = z.enum(INSTRUMENTS);
export type Instrument = z.infer<typeof Instrument>;

export const PLAY_ALONG_MIN_SPEED = 0.05;
export const PLAY_ALONG_MAX_SPEED = 2;
export const PLAY_ALONG_SPEED_STEP = 0.005;
export const RAMP_STEP = 0.05;
export const RAMP_TARGET = 1;
export const RAMP_MIN_STEP = 0.00001;
export const RAMP_MAX_STEP = 0.2;
export const RAMP_MODES = ['relative', 'fixed'] as const;
export const RampMode = z.enum(RAMP_MODES);
export type RampMode = z.infer<typeof RampMode>;
export const DEFAULT_RAMP_MODE: RampMode = 'relative';

export const CLEAN_MIN_ACCURACY = 0.5;
export const CLEAN_MAX_ACCURACY = 1;
export const CLEAN_DEFAULT_ACCURACY = 0.9;
export const CLEAN_ACCURACY_STEP = 0.01;
export const CLEAN_MIN_RUNS = 1;
export const CLEAN_MAX_RUNS = 5;
export const CLEAN_MISSES = ['hold', 'back'] as const;
export const CleanMiss = z.enum(CLEAN_MISSES);
export type CleanMiss = z.infer<typeof CleanMiss>;
export const DEFAULT_CLEAN_MISS: CleanMiss = 'hold';

export const GROW_BYS = ['beat', 'bar'] as const;
export const GrowBy = z.enum(GROW_BYS);
export type GrowBy = z.infer<typeof GrowBy>;
export const DEFAULT_GROW_BY: GrowBy = 'bar';
export const GROW_DIRS = ['forward', 'backward'] as const;
export const GrowDir = z.enum(GROW_DIRS);
export type GrowDir = z.infer<typeof GrowDir>;
export const DEFAULT_GROW_DIR: GrowDir = 'forward';

export const RHYTHM_VARIATIONS = ['off', 'longShort', 'shortLong'] as const;
export const RhythmVariation = z.enum(RHYTHM_VARIATIONS);
export type RhythmVariation = z.infer<typeof RhythmVariation>;
export const DEFAULT_RHYTHM_VARIATION: RhythmVariation = 'off';

export const PLAY_STYLES = ['person', 'written'] as const;
export const PlayStyle = z.enum(PLAY_STYLES);
export type PlayStyle = z.infer<typeof PlayStyle>;
export const DEFAULT_PLAY_STYLE: PlayStyle = 'person';

export const SHUFFLE_MIN_PASSES = 1;
export const SHUFFLE_MAX_PASSES = 20;
export const DEFAULT_SHUFFLE_PASSES = 3;

export const MIN_LOOK_AHEAD = 1;
export const MAX_LOOK_AHEAD = 20;
export const DEFAULT_LOOK_AHEAD = 3;
export const LOOK_AHEAD_STEPS = [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20] as const;

export function clampLookAhead(seconds: number): number {
  return Math.min(MAX_LOOK_AHEAD, Math.max(MIN_LOOK_AHEAD, seconds));
}

export function stepLookAhead(seconds: number, direction: 1 | -1): number {
  const steps: readonly number[] = LOOK_AHEAD_STEPS;
  const next =
    direction > 0
      ? steps.find((s) => s > seconds + 1e-9)
      : [...steps].reverse().find((s) => s < seconds - 1e-9);
  return clampLookAhead(next ?? seconds);
}

export function roundSpeed(speed: number): number {
  return Math.round(speed / PLAY_ALONG_SPEED_STEP) / (1 / PLAY_ALONG_SPEED_STEP);
}

export function stepSpeed(speed: number, direction: 1 | -1): number {
  const place = speed / PLAY_ALONG_SPEED_STEP;
  const next = direction > 0 ? Math.floor(place + 1e-6) + 1 : Math.ceil(place - 1e-6) - 1;
  return roundSpeed(next * PLAY_ALONG_SPEED_STEP);
}

export function speedPercent(speed: number): number {
  return Math.round(speed * 1000) / 10;
}

export function speedPercentExact(speed: number): number {
  return Math.round(speed * 1_000_000_000_000) / 10_000_000_000;
}

export const PLAY_MODES = ['off', 'wait', 'rhythm', 'selfcheck'] as const;
export const PlayMode = z.enum(PLAY_MODES);
export type PlayMode = z.infer<typeof PlayMode>;

export function playModeOf(prefs: Pick<PlayAlongPrefs, 'playMode' | 'waitForMe'>): PlayMode {
  return prefs.playMode ?? (prefs.waitForMe ? 'wait' : 'off');
}

export const PlayAlongPrefs = z.object({
  speed: z.number().min(PLAY_ALONG_MIN_SPEED).max(PLAY_ALONG_MAX_SPEED),
  loop: LoopRange.nullable(),
  loopOn: z.boolean().default(true),
  hidden: z.array(z.int().min(0)).max(64),
  muted: z.array(z.int().min(0)).max(64),
  full: z.boolean(),
  position: z.number().min(0),
  ramp: z.boolean().default(false),
  rampStep: z.number().min(RAMP_MIN_STEP).max(RAMP_MAX_STEP).default(RAMP_STEP),
  rampMode: RampMode.default(DEFAULT_RAMP_MODE),
  rampTarget: z.number().min(PLAY_ALONG_MIN_SPEED).max(PLAY_ALONG_MAX_SPEED).default(RAMP_TARGET),
  cleanGate: z.boolean().default(false),
  cleanAccuracy: z
    .number()
    .min(CLEAN_MIN_ACCURACY)
    .max(CLEAN_MAX_ACCURACY)
    .default(CLEAN_DEFAULT_ACCURACY),
  cleanRuns: z.int().min(CLEAN_MIN_RUNS).max(CLEAN_MAX_RUNS).default(CLEAN_MIN_RUNS),
  cleanMiss: CleanMiss.default(DEFAULT_CLEAN_MISS),
  grow: z.boolean().default(false),
  growBy: GrowBy.default(DEFAULT_GROW_BY),
  growDir: GrowDir.default(DEFAULT_GROW_DIR),
  shufflePasses: z
    .int()
    .min(SHUFFLE_MIN_PASSES)
    .max(SHUFFLE_MAX_PASSES)
    .default(DEFAULT_SHUFFLE_PASSES),
  names: z.boolean().default(false),
  notation: z.boolean().default(true),
  countIn: z.boolean().default(true),
  countInBeats: CountIn.nullable().default(null),
  click: z.boolean().default(false),
  clickGap: GapClick.default(DEFAULT_GAP_CLICK),
  halfBeats: z.boolean().default(false),
  perBeat: PerBeat.nullable().default(null),
  drums: z.boolean().default(false),
  playOn: Instrument.nullable().default(null),
  byHand: z.boolean().nullable().default(null),
  handHidden: z.array(z.int().min(0).max(1)).max(2).default([]),
  handMuted: z.array(z.int().min(0).max(1)).max(2).default([]),
  tails: z.boolean().default(false),
  thinOctaves: z.boolean().default(true),
  lookAhead: z.number().min(MIN_LOOK_AHEAD).max(MAX_LOOK_AHEAD).default(DEFAULT_LOOK_AHEAD),
  notationHeight: z.int().min(40).max(4000).nullable().default(null),
  compact: z.boolean().default(false),
  suggest: z.boolean().default(true),
  chords: z.boolean().default(false),
  playMode: PlayMode.nullable().default(null),
  midiSound: z.boolean().default(true),
  midiDevice: z.string().nullable().default(null),
  waitForMe: z.boolean().default(false),
  anyKey: z.boolean().default(false),
  fromMemory: z.boolean().default(false),
  hands: z.boolean().default(true),
  fretboard: z.boolean().default(true),
  heat: z.boolean().default(true),
  ribbons: z.boolean().default(true),
  rhythmVariation: RhythmVariation.default(DEFAULT_RHYTHM_VARIATION),
  playStyle: PlayStyle.default(DEFAULT_PLAY_STYLE),
});
export type PlayAlongPrefs = z.output<typeof PlayAlongPrefs>;
export const DEFAULT_PLAY_ALONG: PlayAlongPrefs = {
  speed: 1,
  loop: null,
  loopOn: true,
  hidden: [],
  muted: [],
  full: false,
  position: 0,
  ramp: false,
  rampStep: RAMP_STEP,
  rampMode: DEFAULT_RAMP_MODE,
  rampTarget: RAMP_TARGET,
  cleanGate: false,
  cleanAccuracy: CLEAN_DEFAULT_ACCURACY,
  cleanRuns: CLEAN_MIN_RUNS,
  cleanMiss: DEFAULT_CLEAN_MISS,
  grow: false,
  growBy: DEFAULT_GROW_BY,
  growDir: DEFAULT_GROW_DIR,
  shufflePasses: DEFAULT_SHUFFLE_PASSES,
  names: false,
  notation: true,
  countIn: true,
  countInBeats: null,
  click: false,
  clickGap: DEFAULT_GAP_CLICK,
  halfBeats: false,
  perBeat: null,
  drums: false,
  playOn: null,
  byHand: null,
  handHidden: [],
  handMuted: [],
  tails: false,
  thinOctaves: true,
  lookAhead: DEFAULT_LOOK_AHEAD,
  notationHeight: null,
  compact: false,
  suggest: true,
  chords: false,
  playMode: null,
  midiSound: true,
  midiDevice: null,
  waitForMe: false,
  anyKey: false,
  fromMemory: false,
  hands: true,
  fretboard: true,
  heat: true,
  ribbons: true,
  rhythmVariation: DEFAULT_RHYTHM_VARIATION,
  playStyle: DEFAULT_PLAY_STYLE,
};

export const VIEW_MODES = ['page', 'spread', 'width'] as const;
export const ViewMode = z.enum(VIEW_MODES);
export type ViewMode = z.infer<typeof ViewMode>;

export const LANGUAGES = ['en-GB', 'zh-Hant-TW'] as const;
export const Language = z.enum(LANGUAGES);
export type Language = z.infer<typeof Language>;

export const LIBRARY_SORTS = [
  'title',
  'artist',
  'added',
  'edited',
  'opened',
  'practised',
  'neglected',
  'most-practised',
  'tempo',
] as const;
export const LibrarySort = z.enum(LIBRARY_SORTS);
export type LibrarySort = z.infer<typeof LibrarySort>;

export const SortChoice = z.object({ sort: LibrarySort, reversed: z.boolean() });
export type SortChoice = z.infer<typeof SortChoice>;
export const DEFAULT_SORT: SortChoice = { sort: 'title', reversed: false };

export function countInOf(prefs: Pick<PlayAlongPrefs, 'countIn' | 'countInBeats'>): CountIn {
  return prefs.countIn ? (prefs.countInBeats ?? 'bar') : 0;
}

export function perBeatOf(prefs: Pick<PlayAlongPrefs, 'perBeat' | 'halfBeats'>): PerBeat {
  return prefs.perBeat ?? (prefs.halfBeats ? 2 : 'auto');
}
