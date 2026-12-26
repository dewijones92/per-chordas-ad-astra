import type { PieceView } from '@pcaa/shared';
import type { Layout } from '../ui/layout.ts';

export function shownView(wanted: PieceView, layout: Layout): PieceView {
  return layout === 'phone' && wanted === 'split' ? 'notes' : wanted;
}

export function savesView(chosen: PieceView, saved: PieceView | null, layout: Layout): boolean {
  if (layout !== 'phone' || chosen === 'split') return true;
  return saved === 'score' || saved === 'notes';
}
