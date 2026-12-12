import { z } from 'zod';
import { LoopedGone, LoopedSpans, mergeLoopedFiles, mergeLoopedGoneFiles } from './looped.ts';
import { PieceView, PlayAlongPrefs, SortChoice, ViewMode } from './prefs.ts';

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
});

const PIECE_PATH = /^\/piece\/([^/?#]+)/;

function without<T>(map: Record<string, T>, isDead: (key: string) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(map).filter(([key]) => !isDead(key)));
}

export function todayKeyIsPiece(key: string, pieceId: string): boolean {
  const parts = key.split('/');
  return parts.length === 2 && parts[0] === 'piece' ? parts[1] === pieceId : parts[0] === pieceId;
}

export function pruneResumeForPiece(state: ResumeState, pieceId: string): ResumeState {
  const ownKey = (key: string): boolean => key.split('/')[0] === pieceId;
  const todayKey = (key: string): boolean => todayKeyIsPiece(key, pieceId);
  const lastPiece = state.lastPath === null ? null : PIECE_PATH.exec(state.lastPath.path)?.[1];
  return {
    ...state,
    lastPath: lastPiece === pieceId ? null : state.lastPath,
    scores: without(state.scores, ownKey),
    pieceScore: without(state.pieceScore, ownKey),
    loopers: without(state.loopers, ownKey),
    timers: without(state.timers, ownKey),
    opened: without(state.opened, ownKey),
    zoom: without(state.zoom, ownKey),
    playAlong: without(state.playAlong, ownKey),
    pieceView: without(state.pieceView, ownKey),
    bitsTried: without(state.bitsTried, ownKey),
    todayDone: without(state.todayDone, todayKey),
    turnByBars: without(state.turnByBars, ownKey),
    nextTime: without(state.nextTime, todayKey),
    trouble: without(state.trouble, ownKey),
    looped: without(state.looped, ownKey),
    loopedGone: without(state.loopedGone, ownKey),
  };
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
  };
}

export function mergeResume(a: ResumeState, b: ResumeState): ResumeState {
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
  };
}
