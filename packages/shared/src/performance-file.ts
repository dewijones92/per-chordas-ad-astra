import { z } from 'zod';

const Seconds = z.number().min(0);

export const PerformanceOrigin = z.enum(['original', 'from-score']);
export type PerformanceOrigin = z.infer<typeof PerformanceOrigin>;

export const PerformanceFile = z.object({
  format: z.literal('pcaa-performance'),
  version: z.literal(1),
  title: z.string().max(200),
  origin: PerformanceOrigin,
  piano: z.literal('salamander-v3'),
  seconds: z.number().positive(),
  room: z.number().min(0).max(1),
  level: z.number().min(0),
  limiter: z.array(z.tuple([Seconds, z.number().min(0)])),
  columns: z.tuple([
    z.literal('start'),
    z.literal('end'),
    z.literal('pitch'),
    z.literal('velocity'),
  ]),
  notes: z
    .array(z.tuple([Seconds, Seconds, z.int().min(0).max(127), z.number().min(0).max(127)]))
    .min(1),
});
export type PerformanceFile = z.infer<typeof PerformanceFile>;
