export const KEEP_CANCELLED_PX = 24;

export function draws(pointerType: string, fingerDraws: boolean): boolean {
  return pointerType !== 'touch' || fingerDraws;
}

export function keepsWhenCancelled(pointerType: string, drawnPx: number): boolean {
  return pointerType !== 'touch' && drawnPx >= KEEP_CANCELLED_PX;
}
