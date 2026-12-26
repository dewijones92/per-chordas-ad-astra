export class PointerKeys {
  private readonly held = new Map<number, number>();

  holds(pointerId: number): boolean {
    return this.held.has(pointerId);
  }

  press(pointerId: number, pitch: number, down: (pitch: number) => void): void {
    const already = this.isDown(pitch);
    this.held.set(pointerId, pitch);
    if (!already) down(pitch);
  }

  slide(
    pointerId: number,
    pitch: number,
    down: (pitch: number) => void,
    up: (pitch: number) => void,
  ): void {
    if (this.held.get(pointerId) === pitch) return;
    this.release(pointerId, up);
    this.press(pointerId, pitch, down);
  }

  release(pointerId: number, up: (pitch: number) => void): void {
    const pitch = this.held.get(pointerId);
    if (pitch === undefined) return;
    this.held.delete(pointerId);
    if (!this.isDown(pitch)) up(pitch);
  }

  releaseAll(up: (pitch: number) => void): void {
    const pitches = new Set(this.held.values());
    this.held.clear();
    for (const pitch of pitches) up(pitch);
  }

  private isDown(pitch: number): boolean {
    return [...this.held.values()].includes(pitch);
  }
}
