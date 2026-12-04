import { gapSilent, type GapClick } from '@pcaa/shared';
import { barAt, type PerfClick, type Performance } from './performance.ts';
import type { Loop } from './transport.ts';

const BAR_EDGE_SECONDS = 1e-6;

export function gapAnchorBar(perf: Performance, loop: Loop | null, startedFrom: number): number {
  return barAt(perf, (loop ? loop.start : startedFrom) + BAR_EDGE_SECONDS);
}

export function clickGapSilent(
  perf: Performance,
  click: PerfClick,
  gap: GapClick,
  anchor: number,
): boolean {
  return gapSilent(barAt(perf, click.start + BAR_EDGE_SECONDS) - anchor, gap);
}
