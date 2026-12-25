import {
  bitKey,
  isWarmUp,
  pieceKey,
  speedPercent,
  spotSpeed,
  type TodayBit,
  type TodayFacts,
  type TodayPiece,
  type TodaySpot,
} from '@pcaa/shared';
import { bestHandParts } from '../music/hard-bit-best.ts';
import { strings, units } from '../strings.ts';
import { units as english } from '../strings/en.ts';
import { ago } from './sort.ts';

const DAY_MS = 24 * 3600 * 1000;

export const TODAY_LIMIT = 5;
export const TODAY_MAX_BITS_PER_PIECE = 2;
export const BIT_SLOW_GAP = 0.1;
export const BIT_STALE_DAYS = 7;
export const BIT_REST_DAYS = 1;
export const BIT_STALE_CAP_DAYS = 21;
export const BIT_STALE_WEIGHT = 3;
export const PIECE_STALE_DAYS = 3;
export const PIECE_BASE_SCORE = 30;
export const PIECE_STALE_CAP_DAYS = 30;
export const PIECE_STALE_WEIGHT = 2;

export interface TodaySuggestion {
  key: string;
  pieceId: string;
  title: string;
  bit: TodayBit | null;
  spot: TodaySpot | null;
  warmUp: boolean;
  score: number;
  triedAt: number | null;
  lastPractisedAt: number | null;
  bestBpm: number | null;
  targetBpm: number | null;
}

type Stamps = ReadonlyMap<string, number>;
type Rated = Omit<TodaySuggestion, 'bit' | 'spot'>;

interface Practised {
  file: string;
  id: string;
  bestSpeed: number;
}

export function sameLocalDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function rate(
  piece: TodayPiece,
  what: Practised,
  triedAt: number | null,
  now: number,
): Rated | null {
  const days = triedAt === null ? null : (now - triedAt) / DAY_MS;
  if (days !== null && days < BIT_REST_DAYS) return null;
  const gap = Math.max(0, 1 - what.bestSpeed);
  const stale = days !== null && days >= BIT_STALE_DAYS;
  if (gap < BIT_SLOW_GAP && !stale) return null;
  return {
    key: bitKey(piece.id, what.file, what.id),
    pieceId: piece.id,
    title: piece.title,
    warmUp: false,
    score: gap * 100 + Math.min(days ?? BIT_STALE_DAYS, BIT_STALE_CAP_DAYS) * BIT_STALE_WEIGHT,
    triedAt,
    lastPractisedAt: piece.lastPractisedAt,
    bestBpm: piece.bestBpm,
    targetBpm: piece.targetBpm,
  };
}

function bitCandidate(
  piece: TodayPiece,
  bit: TodayBit,
  triedAt: number | null,
  now: number,
): TodaySuggestion | null {
  const rated = rate(piece, bit, triedAt, now);
  return rated && { ...rated, bit, spot: null };
}

function spotCandidate(
  piece: TodayPiece,
  spot: TodaySpot,
  triedAt: number | null,
  now: number,
): TodaySuggestion | null {
  const rated = rate(piece, { ...spot, bestSpeed: spotSpeed(spot) }, triedAt, now);
  return rated && { ...rated, bit: null, spot };
}

function wholePiece(piece: TodayPiece, score: number, warmUp: boolean): TodaySuggestion {
  return {
    key: pieceKey(piece.id),
    pieceId: piece.id,
    title: piece.title,
    bit: null,
    spot: null,
    warmUp,
    score,
    triedAt: null,
    lastPractisedAt: piece.lastPractisedAt,
    bestBpm: piece.bestBpm,
    targetBpm: piece.targetBpm,
  };
}

function pieceCandidate(piece: TodayPiece, now: number): TodaySuggestion | null {
  if (!piece.pinned) return null;
  const days = piece.lastPractisedAt === null ? null : (now - piece.lastPractisedAt) / DAY_MS;
  if (days !== null && days < PIECE_STALE_DAYS) return null;
  return wholePiece(
    piece,
    PIECE_BASE_SCORE +
      Math.min(days ?? PIECE_STALE_CAP_DAYS, PIECE_STALE_CAP_DAYS) * PIECE_STALE_WEIGHT,
    false,
  );
}

export const itemName = (s: TodaySuggestion): string => s.bit?.name ?? s.spot?.name ?? s.title;

const isItem = (s: TodaySuggestion): boolean => s.bit !== null || s.spot !== null;

export function rankToday(
  facts: TodayFacts,
  tried: Stamps,
  done: Stamps,
  now: number,
  limit = TODAY_LIMIT,
): TodaySuggestion[] {
  const candidates: TodaySuggestion[] = [];
  const warmUps: TodaySuggestion[] = [];
  for (const piece of facts.pieces) {
    const warm = isWarmUp(piece.tags);
    if (warm) warmUps.push(wholePiece(piece, 0, true));
    const items = [
      ...piece.bits.flatMap((b) => {
        const c = bitCandidate(piece, b, tried.get(bitKey(piece.id, b.file, b.id)) ?? null, now);
        return c ? [c] : [];
      }),
      ...piece.spots.flatMap((s) => {
        const c = spotCandidate(piece, s, tried.get(bitKey(piece.id, s.file, s.id)) ?? null, now);
        return c ? [c] : [];
      }),
    ];
    const asPiece = items.length === 0 && !warm ? pieceCandidate(piece, now) : null;
    candidates.push(...items, ...(asPiece ? [asPiece] : []));
  }
  const notDoneToday = (c: TodaySuggestion): boolean => {
    const at = done.get(c.key);
    return at === undefined || !sameLocalDay(at, now);
  };
  const leading = warmUps
    .filter(notDoneToday)
    .sort((a, b) => a.title.localeCompare(b.title) || a.pieceId.localeCompare(b.pieceId));
  const open = candidates.filter(notDoneToday);
  open.sort(
    (a, b) =>
      b.score - a.score ||
      a.title.localeCompare(b.title) ||
      (a.bit?.name ?? a.spot?.name ?? '').localeCompare(b.bit?.name ?? b.spot?.name ?? ''),
  );
  const perPiece = new Map<string, number>();
  const chosen: TodaySuggestion[] = [];
  for (const c of open) {
    if (chosen.length >= limit) break;
    const used = perPiece.get(c.pieceId) ?? 0;
    if (isItem(c) && used >= TODAY_MAX_BITS_PER_PIECE) continue;
    perPiece.set(c.pieceId, used + 1);
    chosen.push(c);
  }
  return [...leading, ...chosen];
}

export function describeSuggestion(s: TodaySuggestion, now: number): string {
  const u = units.today;
  const tried = (best: string) =>
    s.triedAt === null ? best : `${best}${units.comma}${u.lastTried(ago(s.triedAt, now))}`;
  if (s.bit) {
    const hands = bestHandParts(s.bit);
    const best = hands
      ? hands.join(' · ')
      : s.bit.bestSpeed > 0
        ? u.best(speedPercent(s.bit.bestSpeed))
        : u.noBest;
    return strings.library.today.bit(s.bit.name, s.title, tried(best));
  }
  if (s.spot) {
    const best =
      s.spot.bestBpm > 0
        ? u.bpm(s.spot.bestBpm, s.spot.targetBpm)
        : u.noBestTempo(s.spot.targetBpm);
    return strings.library.today.bit(s.spot.name, s.title, tried(best));
  }
  const last =
    s.lastPractisedAt === null ? u.notPractised : u.lastPractised(ago(s.lastPractisedAt, now));
  const detail =
    s.bestBpm !== null && s.targetBpm !== null
      ? `${last}${units.comma}${u.bpm(s.bestBpm, s.targetBpm)}`
      : last;
  return s.warmUp
    ? strings.library.today.warmUp(s.title, detail)
    : strings.library.today.piece(s.title, detail);
}

export function sessionLabel(s: TodaySuggestion): string {
  return s.bit || s.spot ? english.session.nameIn(itemName(s), s.title) : s.title;
}

export function suggestionHref(s: TodaySuggestion): string {
  if (s.bit) {
    const params = new URLSearchParams({ bit: s.bit.id, file: s.bit.file });
    return `/piece/${s.pieceId}?${params.toString()}`;
  }
  if (s.spot) {
    const params = new URLSearchParams({ spot: s.spot.id, file: s.spot.file });
    return `/piece/${s.pieceId}?${params.toString()}`;
  }
  return `/piece/${s.pieceId}`;
}
