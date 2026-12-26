import type { PieceView } from '@pcaa/shared';
import type { Layout } from '../ui/layout.ts';

export function shownView(wanted: PieceView, layout: Layout): PieceView {
  return layout === 'phone' && wanted === 'split' ? 'notes' : wanted;
}

export function viewToKeep(chosen: PieceView, kept: PieceView | null, layout: Layout): PieceView {
  return layout === 'phone' && (kept ?? 'split') === 'split' ? 'split' : chosen;
}
