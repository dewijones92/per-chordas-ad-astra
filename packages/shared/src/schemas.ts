import { z } from 'zod';
import {
  AUDIO_EXTENSIONS,
  MUSIC_EXTENSIONS,
  PERFORMANCE_EXTENSION,
  SCORE_EXTENSIONS,
} from './files.ts';
import { PLAY_ALONG_MAX_SPEED, PLAY_ALONG_MIN_SPEED } from './prefs.ts';
import { BasedOn } from './versions.ts';

export const SCHEMA_VERSION = 1;

export const MAX_SCORE_BYTES = 50 * 1024 * 1024;
export const MAX_TRACK_BYTES = 50 * 1024 * 1024;
export const MAX_MUSIC_BYTES = 20 * 1024 * 1024;
export const MAX_TRANSPOSE = 24;
export const MAX_NOTES = 20_000;
export const MAX_ABOUT = 2000;
export const MAX_CHECKS = 20;
export const MAX_FOLDER_LEVELS = 3;
export const MAX_FOLDER_NAME = 60;

const isoTimestamp = z.iso.datetime();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const Slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lower-case letters, digits and single hyphens')
  .max(80)
  .brand<'Slug'>();
export type Slug = z.infer<typeof Slug>;

const FILE_ENDINGS = [
  ...SCORE_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...MUSIC_EXTENSIONS,
  PERFORMANCE_EXTENSION.replace('.', '\\.'),
].join('|');

export const FileName = z
  .string()
  .regex(new RegExp(`^[a-z0-9]+(?:-[a-z0-9]+)*\\.(${FILE_ENDINGS})$`), 'safe file name')
  .max(100)
  .brand<'FileName'>();
export type FileName = z.infer<typeof FileName>;

const isPerformanceName = (name: string): boolean => name.endsWith(`.${PERFORMANCE_EXTENSION}`);
const PerformanceName = FileName.refine(isPerformanceName, 'safe file name');
const ListedName = FileName.refine((name) => !isPerformanceName(name), 'safe file name');

export const Colour = z.string().regex(/^#[0-9a-f]{6}$/i);

export const HttpUrl = z.url({ protocol: /^https?$/ });

const Stars = z
  .number()
  .min(0)
  .max(5)
  .refine((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9, 'stars come in tenths');
const Count = z.int().min(0).max(1_000_000_000);

const SourceRatingFacts = z.object({
  stars: Stars.nullable(),
  ratings: Count.nullable(),
  views: Count.nullable(),
});
const hasAFigure = (r: { stars: number | null; ratings: number | null; views: number | null }) =>
  r.stars !== null || r.ratings !== null || r.views !== null;
const NEEDS_A_FIGURE = 'A rating needs at least one of stars, ratings or views';

export const SourceRatingInput = SourceRatingFacts.refine(hasAFigure, NEEDS_A_FIGURE);
export type SourceRatingInput = z.infer<typeof SourceRatingInput>;

export const SourceRating = SourceRatingFacts.extend({
  notedOn: Day,
}).refine(hasAFigure, NEEDS_A_FIGURE);
export type SourceRating = z.infer<typeof SourceRating>;

export const PieceSource = z.object({
  name: z.string().trim().min(1).max(60),
  url: HttpUrl,
  licence: z.string().trim().min(1).max(100).nullable().default(null),
  licenceUrl: HttpUrl.nullable().default(null),
  rating: SourceRating.nullable().default(null),
});
export type PieceSource = z.infer<typeof PieceSource>;

export const SourceEdit = z.object({ url: HttpUrl, rating: SourceRatingInput.nullable() });
export type SourceEdit = z.infer<typeof SourceEdit>;

export const ScoreRef = z.object({
  file: ListedName,
  name: z.string().min(1).max(200),
  source: PieceSource.optional(),
});
export type ScoreRef = z.infer<typeof ScoreRef>;

export const TrackRef = z.object({
  file: ListedName,
  name: z.string().min(1).max(200),
  source: PieceSource.optional(),
});
export type TrackRef = z.infer<typeof TrackRef>;

export const About = z.string().min(1).max(MAX_ABOUT);

export const FolderPath = z
  .string()
  .transform((path) => path.split('/').map((name) => name.trim()))
  .refine((names) => names.length <= MAX_FOLDER_LEVELS, 'A folder path has at most 3 levels')
  .refine(
    (names) => names.every((name) => name.length >= 1 && name.length <= MAX_FOLDER_NAME),
    'Each folder name needs 1 to 60 characters',
  )
  .transform((names) => names.join('/'));

export const LEVELS = ['first', 'easy', 'middle', 'hard'] as const;
export const Level = z.enum(LEVELS);
export type Level = z.infer<typeof Level>;

export const Check = z.object({
  on: Day,
  by: z.string().trim().min(1).max(80),
  kind: z.enum(['program', 'agent', 'person']),
  result: z.enum(['passed', 'fixed', 'open']),
  note: z.string().trim().min(1).max(1000),
});
export type Check = z.infer<typeof Check>;

export const MusicRef = z.object({
  file: ListedName,
  name: z.string().min(1).max(200),
  transpose: z.int().min(-MAX_TRANSPOSE).max(MAX_TRANSPOSE).default(0),
  source: PieceSource.optional(),
  about: About.optional(),
  level: Level.optional(),
  recording: ListedName.optional(),
  performance: PerformanceName.optional(),
  checks: z.array(Check).max(MAX_CHECKS).optional(),
});
export type MusicRef = z.infer<typeof MusicRef>;

export const Bpm = z.int().min(20).max(400);

export const PersonKey = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);
export type PersonKey = z.infer<typeof PersonKey>;

export const BookmarkMark = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  score: FileName,
  page: z.int().min(1),
  y: z.number().min(0),
});
export type BookmarkMark = z.infer<typeof BookmarkMark>;

export const Bookmark = BookmarkMark.extend({
  targetBpm: Bpm.optional(),
  bestBpm: Bpm.optional(),
  best: z.record(PersonKey, Bpm).optional(),
});
export type Bookmark = z.infer<typeof Bookmark>;

export const BookmarkTarget = z.object({ targetBpm: Bpm.nullable() }).strict();
export type BookmarkTarget = z.infer<typeof BookmarkTarget>;

export const BookmarkBest = z.object({ bpm: Bpm }).strict();
export type BookmarkBest = z.infer<typeof BookmarkBest>;

export const PAGE_BARS_MAX = 64;
export const PageBarsCount = z.int().min(1).max(PAGE_BARS_MAX);
export const PageBarsPut = z.object({ bars: PageBarsCount.nullable() }).strict();
export type PageBarsPut = z.infer<typeof PageBarsPut>;
export const PageNumber = z.int().min(1).max(9999);
export const PageBars = z.record(z.string().regex(/^[1-9]\d{0,3}$/), PageBarsCount);
export type PageBars = z.infer<typeof PageBars>;

export const PieceKey = z.object({ fifths: z.int().min(-7).max(7), minor: z.boolean() });
export type PieceKey = z.infer<typeof PieceKey>;

export const Piece = z.object({
  id: Slug,
  title: z.string().trim().min(1).max(200),
  artist: z.string().trim().max(200).default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  notes: z.string().max(MAX_NOTES).default(''),
  targetBpm: Bpm.nullable().default(null),
  scores: z.array(ScoreRef).default([]),
  tracks: z.array(TrackRef).default([]),
  music: z.array(MusicRef).default([]),
  bookmarks: z.array(Bookmark).default([]),
  pageBars: z.record(z.string().min(1).max(100), PageBars).optional(),
  pinned: z.boolean().default(false),
  source: PieceSource.optional(),
  folder: FolderPath.optional(),
  about: About.optional(),
  originalKey: PieceKey.optional(),
  createdAt: isoTimestamp,
  updatedAt: isoTimestamp,
});
export type Piece = z.infer<typeof Piece>;

export const PieceDraft = Piece.pick({
  title: true,
  artist: true,
  tags: true,
  notes: true,
  targetBpm: true,
  source: true,
  folder: true,
  about: true,
}).partial({ artist: true, tags: true, notes: true, targetBpm: true });
export type PieceDraft = z.input<typeof PieceDraft>;

export const TransposeFile = z.object({
  file: FileName,
  transpose: z.int().min(-MAX_TRANSPOSE).max(MAX_TRANSPOSE),
});
export type TransposeFile = z.infer<typeof TransposeFile>;
const MAX_TRANSPOSED_TOGETHER = 100;

export const FileSourceEdit = z.object({ file: FileName, source: SourceEdit.nullable() });
export type FileSourceEdit = z.infer<typeof FileSourceEdit>;

export const DescribeFile = z
  .object({
    file: FileName,
    about: About.nullable().optional(),
    level: Level.nullable().optional(),
    basedOn: BasedOn.optional(),
  })
  .strict();
export type DescribeFile = z.infer<typeof DescribeFile>;

export const PIECE_DRAFTS = ['notes', 'tags', 'targetBpm', 'folder', 'about'] as const;
export type PieceDraftField = (typeof PIECE_DRAFTS)[number];

export const PiecePatch = z
  .object({
    basedOn: z
      .object({
        notes: BasedOn,
        tags: BasedOn,
        targetBpm: BasedOn,
        folder: BasedOn,
        about: BasedOn,
      })
      .partial()
      .strict(),
    title: z.string().trim().min(1).max(200),
    artist: z.string().trim().max(200),
    tags: z.array(z.string().trim().min(1).max(40)).max(30),
    notes: z.string().max(MAX_NOTES),
    targetBpm: Bpm.nullable(),
    folder: FolderPath.nullable(),
    about: About.nullable(),
    scores: z.array(ScoreRef),
    tracks: z.array(TrackRef),
    music: z.array(MusicRef),
    originalKey: PieceKey.nullable(),
    transposeFile: TransposeFile,
    transposeFiles: z.array(TransposeFile).min(1).max(MAX_TRANSPOSED_TOGETHER),
    describeFile: DescribeFile,
    pinned: z.boolean(),
    source: SourceEdit.nullable(),
    fileSource: FileSourceEdit,
  })
  .partial()
  .strict();
export type PiecePatch = z.input<typeof PiecePatch>;

const Point = z.tuple([z.number(), z.number(), z.number().min(0).max(1)]);

const ItemBase = z.object({ id: z.string().min(1).max(40), colour: Colour });

export const StrokeItem = ItemBase.extend({
  kind: z.literal('stroke'),
  tool: z.enum(['pen', 'highlighter']),
  size: z.number().positive().max(60),
  points: z.array(Point).min(1).max(5000),
});

export const TextItem = ItemBase.extend({
  kind: z.literal('text'),
  x: z.number(),
  y: z.number(),
  text: z.string().min(1).max(2000),
  size: z.number().positive().max(96),
});

export const ShapeItem = ItemBase.extend({
  kind: z.literal('shape'),
  shape: z.enum(['line', 'arrow', 'rect', 'ellipse']),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  size: z.number().positive().max(30),
});

export const STAMP_GLYPHS = [
  '1',
  '2',
  '3',
  '4',
  'T',
  '↑',
  '↓',
  'P',
  'H',
  'S',
  '𝄆',
  '𝄇',
  '✓',
  '!',
] as const;
export const StampItem = ItemBase.extend({
  kind: z.literal('stamp'),
  glyph: z.enum(STAMP_GLYPHS),
  x: z.number(),
  y: z.number(),
  size: z.number().positive().max(96),
});

const InkPoint = z.tuple([z.number(), z.number()]);

export const InkItem = ItemBase.extend({
  kind: z.literal('ink'),
  fillRule: z.enum(['nonzero', 'evenodd']),
  paths: z.array(z.array(InkPoint).min(2).max(5000)).min(1).max(200),
});

export const AnnotationItem = z.discriminatedUnion('kind', [
  StrokeItem,
  TextItem,
  ShapeItem,
  StampItem,
  InkItem,
]);
export type AnnotationItem = z.infer<typeof AnnotationItem>;
export type StrokeItem = z.infer<typeof StrokeItem>;
export type TextItem = z.infer<typeof TextItem>;
export type ShapeItem = z.infer<typeof ShapeItem>;
export type StampItem = z.infer<typeof StampItem>;
export type InkItem = z.infer<typeof InkItem>;

export const PDF_MARKS_VERSION = 1;

export const PdfImport = z.object({
  version: z.int().min(1),
  at: isoTimestamp,
  converted: z.int().min(0),
  hidePdfAnnotations: z.boolean(),
  skipped: z.array(z.string().max(80)).max(20),
});
export type PdfImport = z.infer<typeof PdfImport>;

const pageKey = z.string().regex(/^[1-9][0-9]*$/);
const AnnotationPages = z.record(pageKey, z.array(AnnotationItem));

export const QuarterTurn = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type QuarterTurn = z.infer<typeof QuarterTurn>;

export const PageTurns = z.record(pageKey, QuarterTurn);
export type PageTurns = z.infer<typeof PageTurns>;

export const PageTurnRequest = z.object({ page: z.int().min(1), turn: QuarterTurn }).strict();
export type PageTurnRequest = z.infer<typeof PageTurnRequest>;

export const Annotations = z.object({
  version: z.literal(1),
  pages: AnnotationPages,
  pdfImport: PdfImport.optional(),
  turns: PageTurns.optional(),
});
export type Annotations = z.infer<typeof Annotations>;

export const PdfImportRequest = PdfImport.omit({ at: true }).extend({ pages: AnnotationPages });
export type PdfImportRequest = z.infer<typeof PdfImportRequest>;
export const emptyAnnotations = (): Annotations => ({ version: 1, pages: {} });

export const AnnotationChanges = z
  .object({
    version: z.literal(1),
    put: AnnotationPages,
    remove: z.array(z.string().min(1).max(40)).max(10_000),
  })
  .strict();
export type AnnotationChanges = z.infer<typeof AnnotationChanges>;

export const Loop = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  rate: z.number().min(0.25).max(2),
});
export type Loop = z.infer<typeof Loop>;

export const Loops = z.object({
  tracks: z.record(z.string(), z.array(Loop)),
});
export type Loops = z.infer<typeof Loops>;

export function personFromEmail(email: string | undefined): PersonKey | null {
  const local = (email ?? '').trim().toLowerCase().split('@')[0] ?? '';
  const key = local
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 64);
  return key === '' ? null : key;
}

const BestSpeed = z.number().min(0).max(PLAY_ALONG_MAX_SPEED);

export const HardBitHand = z.enum(['both', 'right', 'left']);
export type HardBitHand = z.infer<typeof HardBitHand>;

export const HandBests = z.object({ right: BestSpeed.optional(), left: BestSpeed.optional() });
export type HandBests = z.infer<typeof HandBests>;

export const ColdTry = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  at: isoTimestamp,
  speed: z.number().min(PLAY_ALONG_MIN_SPEED).max(PLAY_ALONG_MAX_SPEED),
  hand: HardBitHand.default('both'),
  clean: z.boolean().optional(),
});
export type ColdTry = z.infer<typeof ColdTry>;

export const HardBit = z
  .object({
    id: z.string().min(1).max(40),
    name: z.string().trim().min(1).max(120),
    from: z.int().min(0),
    to: z.int().min(0),
    fromBar: z.int().min(0),
    toBar: z.int().min(0),
    fromBeat: z.int().min(0).max(63).optional(),
    toBeat: z.int().min(1).max(64).optional(),
    bestSpeed: BestSpeed,
    best: z.record(PersonKey, BestSpeed).optional(),
    bestHand: HandBests.optional(),
    bestHandBy: z.record(PersonKey, HandBests).optional(),
    cold: ColdTry.optional(),
    coldBy: z.record(PersonKey, ColdTry).optional(),
  })
  .refine((b) => b.to >= b.from, 'A hard bit must end at or after its start');
export type HardBit = z.infer<typeof HardBit>;

export const HardBitBest = z.object({
  bestSpeed: BestSpeed,
  hand: HardBitHand.default('both'),
});
export type HardBitBest = z.infer<typeof HardBitBest>;

export const HardBits = z.object({
  files: z.record(z.string(), z.array(HardBit)),
});
export type HardBits = z.infer<typeof HardBits>;

export const FINGERS = ['1', '2', '3', '4', '5'] as const;
export const FingerText = z.enum(FINGERS);
export type FingerText = z.infer<typeof FingerText>;
export const NoteKey = z.string().regex(/^s\d{1,3}m\d{1,5}t-?\d{1,9}p\d{1,3}$/);

export const noteOverlay = <V extends z.ZodType>(value: V) =>
  z.object({ files: z.record(z.string(), z.record(NoteKey, value)) });
export const fileNoteOverlay = <V extends z.ZodType>(value: V) =>
  z.object({ notes: z.record(NoteKey, value) });

export const FileFingering = fileNoteOverlay(FingerText);
export type FileFingering = z.infer<typeof FileFingering>;

export const Fingering = noteOverlay(FingerText);
export type Fingering = z.infer<typeof Fingering>;

export const FingerChange = z.object({
  note: NoteKey,
  finger: FingerText.nullable(),
  label: z.string().min(1).max(60),
});
export type FingerChange = z.infer<typeof FingerChange>;

export const HANDS = ['right', 'left'] as const;
export const NoteHand = z.enum(HANDS);
export type NoteHand = z.infer<typeof NoteHand>;

export const FileHandMoves = fileNoteOverlay(NoteHand);
export type FileHandMoves = z.infer<typeof FileHandMoves>;

export const HandMoves = noteOverlay(NoteHand);
export type HandMoves = z.infer<typeof HandMoves>;

export const MAX_NOTE_EDITS = 40;

export const HandMoveChange = z.object({
  notes: z
    .array(z.object({ note: NoteKey, hand: NoteHand.nullable() }))
    .min(1)
    .max(MAX_NOTE_EDITS),
  label: z.string().min(1).max(60),
});
export type HandMoveChange = z.infer<typeof HandMoveChange>;

export const Setlist = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  pieceIds: z.array(Slug),
});
export type Setlist = z.infer<typeof Setlist>;

export const Setlists = z.object({ setlists: z.array(Setlist) });
export type Setlists = z.infer<typeof Setlists>;

export const SetlistsSave = Setlists.extend({ basedOn: BasedOn.optional() });
export type SetlistsSave = z.infer<typeof SetlistsSave>;

export const SetlistPieceAdd = z.object({ pieceId: Slug }).strict();
export type SetlistPieceAdd = z.infer<typeof SetlistPieceAdd>;

export const PracticeSession = z.object({
  id: z.string().min(1).max(40),
  pieceId: Slug,
  startedAt: isoTimestamp,
  durationSec: z
    .int()
    .min(1)
    .max(24 * 3600),
  bpm: Bpm.nullable(),
  note: z.string().max(2000),
  who: PersonKey.optional(),
});
export type PracticeSession = z.infer<typeof PracticeSession>;

export const NewPracticeSession = PracticeSession.omit({ id: true, who: true });
export type NewPracticeSession = z.infer<typeof NewPracticeSession>;

export const BestMark = z
  .object({
    kind: z.literal('best'),
    id: z.string().min(1).max(40),
    pieceId: Slug,
    startedAt: isoTimestamp,
    key: z.string().min(1).max(260),
    bpm: Bpm.optional(),
    speed: BestSpeed.optional(),
    hand: HardBitHand.optional(),
    who: PersonKey.optional(),
  })
  .refine(
    (mark) => (mark.bpm === undefined) !== (mark.speed === undefined),
    'A best line carries a tempo or a speed, never both',
  );
export type BestMark = z.infer<typeof BestMark>;
