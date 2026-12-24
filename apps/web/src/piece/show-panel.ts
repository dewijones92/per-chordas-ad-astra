export const CHANGED_PANEL = '[data-testid="changed-elsewhere"]';

export function showPanel(panel: HTMLElement): void {
  const section = panel.closest('details');
  if (section) section.open = true;
  if (typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
}
