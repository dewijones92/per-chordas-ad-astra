export const CHANGED_PANEL =
  '[data-testid="changed-elsewhere"], [data-testid="changed-elsewhere-kept"]';

export const SHOW_PANEL = 'pcaa-show-panel';

export function showPanel(panel: HTMLElement): void {
  panel.dispatchEvent(new Event(SHOW_PANEL, { bubbles: true }));
  const section = panel.closest('details');
  if (section) section.open = true;
  if (typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest' });
}
