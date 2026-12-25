import { z } from 'zod';
import { LoopedGone, LoopedSpans, mergeLoopedFiles, mergeLoopedGoneFiles } from './looped.ts';
import { Language, PieceView, PlayAlongPrefs, SortChoice, ViewMode } from './prefs.ts';

const at = z.number().int().nonnegative();
const key = z.string().min(1).max(200);
const bitKeyText = z.string().min(1).max(260);

export const SESSION_MINUTES_MIN = 1;
export const SESSION_MINUTES_MAX = 60;
export const SESSION_MINUTES_DEFAULT = 5;
export const NEXT_TIME_MAX = 200;
export const NEXT_TIME_LABEL_MAX = 200;

export const NextTimeNote = z.object({
  text: z.string().max(NEXT_TIME_MAX),
  label: z.string().max(NEXT_TIME_LABEL_MAX),
  at,
});
export type NextTimeNote = z.output<typeof NextTimeNote>;

export const HEAT_MAX_PLAYS = 9999;
export const BarHeat = z.object({
  heat: z.number().min(0).max(1),
  plays: z.int().min(0).max(HEAT_MAX_PLAYS),
});
export type BarHeat = z.output<typeof BarHeat>;
export const TroubleBars = z.record(z.string().regex(/^\d{1,6}$/), BarHeat);
export type TroubleBars = z.output<typeof TroubleBars>;

const switchSetting = z.object({ on: z.boolean(), at }).nullable().default(null);

export const ResumeState = z.object({
  lastPath: z
    .object({ path: z.string().max(200), at })
    .nullable()
    .default(null),
  scores: z.record(key, z.object({ page: z.int().min(1), y: z.number().min(0), at })).default({}),
  pieceScore: z.record(key, z.object({ file: z.string().min(1).max(100), at })).default({}),
  loopers: z
    .record(
      key,
      z.object({
        track: z.string().min(1).max(100),
        positionSec: z.number().min(0),
        rate: z.number().min(0.25).max(2),
        loop: z.object({ startSec: z.number().min(0), endSec: z.number().min(0) }).nullable(),
        looping: z.boolean().default(true),
        at,
      }),
    )
    .default({}),
  timers: z
    .record(key, z.object({ accumulatedMs: z.number().min(0), startedAt: z.number().min(0), at }))
    .default({}),
  opened: z.record(key, z.object({ at })).default({}),
  zoom: z.record(key, z.object({ value: z.number().positive().max(100), at })).default({}),
  viewMode: z.object({ mode: ViewMode, at }).nullable().default(null),
  language: z.object({ code: Language, at }).nullable().default(null),
  librarySort: SortChoice.extend({ at }).nullable().default(null),
  learnKey: switchSetting,
  scoreFocus: switchSetting,
  playAlong: z.record(key, PlayAlongPrefs.extend({ at })).default({}),
  pieceView: z
    .record(key, z.object({ mode: PieceView, file: z.string().max(100).nullable(), at }))
    .default({}),
  bitsTried: z.record(bitKeyText, z.object({ at })).default({}),
  todayDone: z.record(bitKeyText, z.object({ at })).default({}),
  sessionMinutes: z
    .object({ minutes: z.int().min(SESSION_MINUTES_MIN).max(SESSION_MINUTES_MAX), at })
    .nullable()
    .default(null),
  sessionRounds: switchSetting,
  turnByBars: z.record(key, z.object({ on: z.boolean(), at })).default({}),
  nextTime: z.record(bitKeyText, NextTimeNote).default({}),
  trouble: z.record(key, z.object({ at, bars: TroubleBars })).default({}),
  looped: z.record(key, LoopedSpans).default({}),
  loopedGone: z.record(key, LoopedGone).default({}),
  forgotten: z.record(key, at).default({}),
});
export type ResumeState = z.output<typeof ResumeState>;

export const emptyResume = (): ResumeState => ({
  lastPath: null,
  scores: {},
  pieceScore: {},
  loopers: {},
  timers: {},
  opened: {},
  zoom: {},
  viewMode: null,
  language: null,
  librarySort: null,
  learnKey: null,
  scoreFocus: null,
  playAlong: {},
  pieceView: {},
  bitsTried: {},
  todayDone: {},
  sessionMinutes: null,
  sessionRounds: null,
  turnByBars: {},
  nextTime: {},
  trouble: {},
  looped: {},
  loopedGone: {},
  forgotten: {},
});

const PIECE_PATH = /^\/piece\/([^/?#]+)/;

type Keeps = (pieceId: string, at: number) => boolean;

const pieceOfKey = (key: string): string => key.split('/')[0] ?? key;

function pieceOfTodayKey(key: string): string {
  const parts = key.split('/');
  return (parts.length === 2 && parts[0] === 'piece' ? parts[1] : parts[0]) ?? key;
}

export function todayKeyIsPiece(key: string, pieceId: string): boolean {
  return pieceOfTodayKey(key) === pieceId;
}

function keepStamped<T extends { at: number }>(
  map: Record<string, T>,
  keeps: Keeps,
  pieceOf = pieceOfKey,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(map).filter(([key, value]) => keeps(pieceOf(key), value.at)),
  );
}

function keepSpans<T>(
  files: Record<string, Record<string, T>>,
  keeps: Keeps,
  atOf: (span: T) => number,
): Record<string, Record<string, T>> {
  return Object.fromEntries(
    Object.entries(files).flatMap(([file, spans]): [string, Record<string, T>][] => {
      const pieceId = pieceOfKey(file);
      const kept = Object.entries(spans).filter(([, span]) => keeps(pieceId, atOf(span)));
      return kept.length > 0 || keeps(pieceId, 0) ? [[file, Object.fromEntries(kept)]] : [];
    }),
  );
}

function keepPlaces(state: ResumeState, keeps: Keeps): ResumeState {
  const { lastPath } = state;
  const lastPiece = lastPath === null ? undefined : PIECE_PATH.exec(lastPath.path)?.[1];
  const lastGone = lastPath !== null && lastPiece !== undefined && !keeps(lastPiece, lastPath.at);
  return {
    ...state,
    lastPath: lastGone ? null : lastPath,
    scores: keepStamped(state.scores, keeps),
    pieceScore: keepStamped(state.pieceScore, keeps),
    loopers: keepStamped(state.loopers, keeps),
    timers: keepStamped(state.timers, keeps),
    opened: keepStamped(state.opened, keeps),
    zoom: keepStamped(state.zoom, keeps),
    playAlong: keepStamped(state.playAlong, keeps),
    pieceView: keepStamped(state.pieceView, keeps),
    bitsTried: keepStamped(state.bitsTried, keeps),
    todayDone: keepStamped(state.todayDone, keeps, pieceOfTodayKey),
    turnByBars: keepStamped(state.turnByBars, keeps),
    nextTime: keepStamped(state.nextTime, keeps, pieceOfTodayKey),
    trouble: keepStamped(state.trouble, keeps),
    looped: keepSpans(state.looped, keeps, (span) => span.last),
    loopedGone: keepSpans(state.loopedGone, keeps, (goneAt) => goneAt),
  };
}

export function pruneResumeForPiece(state: ResumeState, pieceId: string): ResumeState {
  return keepPlaces(state, (id) => id !== pieceId);
}

export function forgetPieceInResume(state: ResumeState, pieceId: string, at: number): ResumeState {
  return {
    ...pruneResumeForPiece(state, pieceId),
    forgotten: newestMarks(state.forgotten, { [pieceId]: at }),
  };
}

export function liftForgotten(state: ResumeState, pieceIds: ReadonlySet<string>): ResumeState {
  return {
    ...state,
    forgotten: Object.fromEntries(
      Object.entries(state.forgotten).filter(([id]) => !pieceIds.has(id)),
    ),
  };
}

function newestMarks(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const marks = new Map(Object.entries(a));
  for (const [id, at] of Object.entries(b)) marks.set(id, Math.max(at, marks.get(id) ?? 0));
  return Object.fromEntries(marks);
}

function withoutForgotten(state: ResumeState, forgotten: Record<string, number>): ResumeState {
  const marks = new Map(Object.entries(forgotten));
  if (marks.size === 0) return state;
  return keepPlaces(state, (id, at) => {
    const mark = marks.get(id);
    return mark === undefined || at > mark;
  });
}

function newest<T extends { at: number }>(
  a: Record<string, T>,
  b: Record<string, T>,
): Record<string, T> {
  const merged: Record<string, T> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const current = merged[k];
    if (current === undefined || v.at >= current.at) merged[k] = v;
  }
  return merged;
}

function newerOf<T extends { at: number }>(a: T | null, b: T | null): T | null {
  if (a === null) return b;
  if (b === null) return a;
  return b.at >= a.at ? b : a;
}

function changedEntries<T>(before: Record<string, T>, after: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => {
      const prior = before[key];
      return prior === undefined || JSON.stringify(prior) !== JSON.stringify(value);
    }),
  );
}

function changedValue<T>(before: T | null, after: T | null): T | null {
  return JSON.stringify(before) === JSON.stringify(after) ? null : after;
}

export function resumeChangesSince(before: ResumeState, after: ResumeState): ResumeState {
  return {
    lastPath: changedValue(before.lastPath, after.lastPath),
    scores: changedEntries(before.scores, after.scores),
    pieceScore: changedEntries(before.pieceScore, after.pieceScore),
    loopers: changedEntries(before.loopers, after.loopers),
    timers: changedEntries(before.timers, after.timers),
    opened: changedEntries(before.opened, after.opened),
    zoom: changedEntries(before.zoom, after.zoom),
    viewMode: changedValue(before.viewMode, after.viewMode),
    language: changedValue(before.language, after.language),
    librarySort: changedValue(before.librarySort, after.librarySort),
    learnKey: changedValue(before.learnKey, after.learnKey),
    scoreFocus: changedValue(before.scoreFocus, after.scoreFocus),
    playAlong: changedEntries(before.playAlong, after.playAlong),
    pieceView: changedEntries(before.pieceView, after.pieceView),
    bitsTried: changedEntries(before.bitsTried, after.bitsTried),
    todayDone: changedEntries(before.todayDone, after.todayDone),
    sessionMinutes: changedValue(before.sessionMinutes, after.sessionMinutes),
    sessionRounds: changedValue(before.sessionRounds, after.sessionRounds),
    turnByBars: changedEntries(before.turnByBars, after.turnByBars),
    nextTime: changedEntries(before.nextTime, after.nextTime),
    trouble: changedEntries(before.trouble, after.trouble),
    looped: changedEntries(before.looped, after.looped),
    loopedGone: changedEntries(before.loopedGone, after.loopedGone),
    forgotten: changedEntries(before.forgotten, after.forgotten),
  };
}

export function mergeResume(first: ResumeState, second: ResumeState): ResumeState {
  const forgotten = newestMarks(first.forgotten, second.forgotten);
  const a = withoutForgotten(first, forgotten);
  const b = withoutForgotten(second, forgotten);
  const loopedGone = mergeLoopedGoneFiles(a.loopedGone, b.loopedGone);
  return {
    lastPath: newerOf(a.lastPath, b.lastPath),
    scores: newest(a.scores, b.scores),
    pieceScore: newest(a.pieceScore, b.pieceScore),
    loopers: newest(a.loopers, b.loopers),
    timers: newest(a.timers, b.timers),
    opened: newest(a.opened, b.opened),
    zoom: newest(a.zoom, b.zoom),
    viewMode: newerOf(a.viewMode, b.viewMode),
    language: newerOf(a.language, b.language),
    librarySort: newerOf(a.librarySort, b.librarySort),
    learnKey: newerOf(a.learnKey, b.learnKey),
    scoreFocus: newerOf(a.scoreFocus, b.scoreFocus),
    playAlong: newest(a.playAlong, b.playAlong),
    pieceView: newest(a.pieceView, b.pieceView),
    bitsTried: newest(a.bitsTried, b.bitsTried),
    todayDone: newest(a.todayDone, b.todayDone),
    sessionMinutes: newerOf(a.sessionMinutes, b.sessionMinutes),
    sessionRounds: newerOf(a.sessionRounds, b.sessionRounds),
    turnByBars: newest(a.turnByBars, b.turnByBars),
    nextTime: newest(a.nextTime, b.nextTime),
    trouble: newest(a.trouble, b.trouble),
    looped: mergeLoopedFiles(a.looped, b.looped, loopedGone),
    loopedGone,
    forgotten,
  };
}
