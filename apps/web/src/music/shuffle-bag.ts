export type Random = () => number;

export interface ShuffleStep {
  bit: string;
  pass: number;
  left: number;
}

function swap(bag: string[], i: number, j: number): void {
  const a = bag[i];
  const b = bag[j];
  if (a === undefined || b === undefined) return;
  bag[i] = b;
  bag[j] = a;
}

export function nextBag(ids: readonly string[], last: string | null, random: Random): string[] {
  const bag = [...ids];
  for (let i = bag.length - 1; i > 0; i--) swap(bag, i, Math.floor(random() * (i + 1)));
  if (bag.length > 1 && bag[0] === last) swap(bag, 0, bag.length - 1);
  return bag;
}

export class ShuffleRun {
  private ids: string[];
  private rest: string[];
  private bit: string;
  private pass = 1;
  private passes: number;
  private readonly random: Random;

  constructor(ids: readonly string[], passes: number, random: Random) {
    this.ids = [...ids];
    this.passes = passes;
    this.random = random;
    const bag = nextBag(this.ids, null, random);
    this.bit = bag[0] ?? '';
    this.rest = bag.slice(1);
  }

  get step(): ShuffleStep {
    return { bit: this.bit, pass: this.pass, left: this.rest.length };
  }

  advance(): ShuffleStep {
    if (this.pass < this.passes) this.pass += 1;
    else this.moveOn();
    return this.step;
  }

  setPasses(passes: number): void {
    this.passes = passes;
  }

  sync(ids: readonly string[]): boolean {
    this.ids = [...ids];
    const present = new Set(ids);
    this.rest = this.rest.filter((id) => present.has(id));
    if (present.has(this.bit)) return false;
    this.moveOn();
    return true;
  }

  private moveOn(): void {
    let upcoming = this.rest.shift();
    if (upcoming === undefined) {
      const bag = nextBag(this.ids, this.bit, this.random);
      upcoming = bag[0] ?? this.bit;
      this.rest = bag.slice(1);
    }
    this.bit = upcoming;
    this.pass = 1;
  }
}

export interface ShuffleSnapshot {
  version: number;
  on: boolean;
  bit: string | null;
  pass: number;
  passes: number;
  left: number;
}

const DEFAULT_PASSES = 3;

export class ShuffleStore {
  private run: ShuffleRun | null = null;
  private passes = DEFAULT_PASSES;
  private lastWrapAt: number | null = null;
  private moved = false;
  private version = 0;
  private snapshot: ShuffleSnapshot = {
    version: 0,
    on: false,
    bit: null,
    pass: 0,
    passes: DEFAULT_PASSES,
    left: 0,
  };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): ShuffleSnapshot => this.snapshot;

  private publish(): void {
    const step = this.run?.step ?? null;
    this.version += 1;
    this.snapshot = {
      version: this.version,
      on: step !== null,
      bit: step?.bit ?? null,
      pass: step?.pass ?? 0,
      passes: this.passes,
      left: step?.left ?? 0,
    };
    for (const listener of this.listeners) listener();
  }

  start(ids: readonly string[], passes: number, random: Random = Math.random): ShuffleStep | null {
    if (ids.length < 2) {
      console.info('dewidebug shuffle not started', { bits: ids.length });
      return null;
    }
    this.passes = passes;
    this.lastWrapAt = null;
    this.moved = false;
    this.run = new ShuffleRun(ids, passes, random);
    console.info('dewidebug shuffle on', { bits: ids.length, passes });
    this.publish();
    return this.run.step;
  }

  advance(): ShuffleStep | null {
    const run = this.run;
    if (!run) return null;
    const from = run.step.bit;
    const step = run.advance();
    if (step.bit !== from) this.moved = true;
    console.info('dewidebug shuffle next', {
      from,
      to: step.bit,
      pass: step.pass,
      passes: this.passes,
      bagLeft: step.left,
    });
    this.publish();
    return step;
  }

  advanceAt(wrapAt: number): ShuffleStep | null {
    const run = this.run;
    if (!run) return null;
    if (this.lastWrapAt !== null && Math.abs(wrapAt - this.lastWrapAt) < 1e-6) {
      console.info('dewidebug shuffle wrap already planned', { wrapAt });
      return run.step;
    }
    this.lastWrapAt = wrapAt;
    return this.advance();
  }

  consumeMove(): boolean {
    const moved = this.moved;
    this.moved = false;
    return moved;
  }

  setPasses(passes: number): void {
    if (passes === this.passes) return;
    this.passes = passes;
    this.run?.setPasses(passes);
    this.publish();
  }

  sync(ids: readonly string[]): void {
    const run = this.run;
    if (!run) return;
    if (ids.length < 2) {
      this.stop('fewer than two hard bits left');
      return;
    }
    const before = run.step;
    const moved = run.sync(ids);
    const after = run.step;
    if (moved)
      console.info('dewidebug shuffle next', {
        from: before.bit,
        to: after.bit,
        bagLeft: after.left,
        why: 'the bit playing was deleted',
      });
    if (before.bit !== after.bit || before.pass !== after.pass || before.left !== after.left)
      this.publish();
  }

  stop(why: string): void {
    if (!this.run) return;
    console.info('dewidebug shuffle off', { why });
    this.run = null;
    this.lastWrapAt = null;
    this.moved = false;
    this.publish();
  }
}
