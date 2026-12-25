import { z } from 'zod';
import { Bpm, FileName, HandBests, Piece, Slug } from './schemas.ts';

const WARM_UP_TAGS: ReadonlySet<string> = new Set(['warm-up', 'warmup', '暖身']);

export const isWarmUp = (tags: readonly string[]): boolean =>
  tags.some((tag) => WARM_UP_TAGS.has(tag.trim().toLowerCase()));

export const TodayBit = z.object({
  file: FileName,
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  fromBar: z.int().min(0),
  toBar: z.int().min(0),
  bestSpeed: z.number().min(0),
  bestHand: HandBests.optional(),
});
export type TodayBit = z.infer<typeof TodayBit>;

export const TodaySpot = z.object({
  file: FileName,
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  page: z.int().min(1),
  targetBpm: Bpm,
  bestBpm: z.int().min(0).max(400),
});
export type TodaySpot = z.infer<typeof TodaySpot>;

export const spotSpeed = (spot: Pick<TodaySpot, 'bestBpm' | 'targetBpm'>): number =>
  spot.bestBpm / spot.targetBpm;

export const TodayPiece = z.object({
  id: Slug,
  title: z.string().min(1).max(200),
  pinned: z.boolean(),
  targetBpm: Bpm.nullable(),
  lastPractisedAt: z.int().min(0).nullable(),
  bestBpm: Bpm.nullable(),
  bits: z.array(TodayBit),
  spots: z.array(TodaySpot).default([]),
  tags: Piece.shape.tags,
});
export type TodayPiece = z.infer<typeof TodayPiece>;

export const TodayFacts = z.object({ pieces: z.array(TodayPiece) });
export type TodayFacts = z.infer<typeof TodayFacts>;

export const bitKey = (pieceId: string, file: string, bitId: string): string =>
  `${pieceId}/${file}/${bitId}`;
export const pieceKey = (pieceId: string): string => `piece/${pieceId}`;
