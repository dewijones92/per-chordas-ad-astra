import { describe, expect, it } from 'vitest';
import {
  bpmForBar,
  clampBpm,
  defaultSettings,
  tickSounds,
  TickScheduler,
  type MetronomeSettings,
} from '../src/metronome/scheduler.ts';
import { tapTempo } from '../src/metronome/tap-tempo.ts';

const settings = (over: Partial<MetronomeSettings> = {}): MetronomeSettings => ({
  ...defaultSettings(),
  ...over,
});

describe('TickScheduler', () => {
  it('spaces quarter notes by 60/bpm and accents the first beat of each bar', () => {
    const ticks = new TickScheduler(settings({ bpm: 120, beatsPerBar: 3 }), 10).until(10 + 3);
    expect(ticks.map((t) => t.time)).toEqual([10, 10.5, 11, 11.5, 12, 12.5]);
    expect(ticks.map((t) => t.kind)).toEqual(['bar', 'beat', 'beat', 'bar', 'beat', 'beat']);
    expect(ticks.map((t) => t.bar)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it('subdivides beats and marks the off-beats as sub ticks', () => {
    const ticks = new TickScheduler(settings({ bpm: 60, beatsPerBar: 2, subdivision: 3 }), 0).until(
      2,
    );
    expect(ticks).toHaveLength(6);
    expect(ticks[1]?.time).toBeCloseTo(1 / 3);
    expect(ticks.map((t) => t.kind)).toEqual(['bar', 'sub', 'sub', 'beat', 'sub', 'sub']);
  });

  it('does not accent when accenting is off', () => {
    const ticks = new TickScheduler(settings({ accentFirstBeat: false }), 0).until(1);
    expect(ticks.every((t) => t.kind === 'beat')).toBe(true);
  });

  it('does not drift over a long session', () => {
    const scheduler = new TickScheduler(settings({ bpm: 97, subdivision: 3 }), 0);
    const ticks = scheduler.until(3600);
    const last = ticks.at(-1)!;
    expect(ticks).toHaveLength(97 * 60 * 3);
    expect(last.time).toBeCloseTo(3600 - 60 / 97 / 3, 9);
  });

  it('never emits a tick at or beyond the horizon, and continues seamlessly', () => {
    const scheduler = new TickScheduler(settings({ bpm: 60 }), 0);
    expect(scheduler.until(1).map((t) => t.time)).toEqual([0]);
    expect(scheduler.peekTime()).toBe(1);
    expect(scheduler.until(3).map((t) => t.time)).toEqual([1, 2]);
  });
});

describe('speed trainer', () => {
  const trainer = { enabled: true, stepBpm: 10, everyBars: 2, maxBpm: 100 };

  it('raises the tempo every N bars up to the ceiling', () => {
    const s = settings({ bpm: 80, trainer });
    expect([0, 1, 2, 3, 4, 5, 6, 40].map((bar) => bpmForBar(s, bar))).toEqual([
      80, 80, 90, 90, 100, 100, 100, 100,
    ]);
  });

  it('is ignored when disabled', () => {
    expect(bpmForBar(settings({ bpm: 80, trainer: { ...trainer, enabled: false } }), 10)).toBe(80);
  });

  it('applies the new tempo from the bar it changes on', () => {
    const ticks = new TickScheduler(
      settings({
        bpm: 60,
        beatsPerBar: 1,
        trainer: { ...trainer, everyBars: 1, stepBpm: 60, maxBpm: 120 },
      }),
      0,
    ).until(2);
    expect(ticks.map((t) => [t.time, t.bpm])).toEqual([
      [0, 60],
      [1, 120],
      [1.5, 120],
    ]);
  });
});

describe('clampBpm', () => {
  it('keeps tempo in a playable range', () => {
    expect([5, 72.6, 900].map(clampBpm)).toEqual([20, 73, 400]);
  });
});

describe('tapTempo', () => {
  it('needs two taps, then averages the last few intervals', () => {
    let state = tapTempo([], 0);
    expect(state.bpm).toBeNull();
    state = tapTempo(state.taps, 500);
    expect(state.bpm).toBe(120);
    state = tapTempo(state.taps, 1100);
    expect(state.bpm).toBe(109);
  });

  it('starts over after a long pause', () => {
    const state = tapTempo([0, 500], 5000);
    expect(state).toEqual({ taps: [5000], bpm: null });
  });

  it('only remembers a short window of taps', () => {
    let taps: number[] = [];
    for (let t = 0; t <= 3000; t += 250) taps = tapTempo(taps, t).taps;
    expect(taps).toHaveLength(5);
  });
});

describe('changing tempo while running', () => {
  it('continues from the same bar and beat, keeping the trainer’s progress', () => {
    const trainer = { enabled: true, stepBpm: 10, everyBars: 1, maxBpm: 200 };
    const first = new TickScheduler(settings({ bpm: 60, beatsPerBar: 4, trainer }), 0);
    first.until(4 + 1.6);
    const position = first.position();
    expect(position).toMatchObject({ bar: 1, beat: 2, sub: 0 });
    const resumed = new TickScheduler(
      settings({ bpm: 61, beatsPerBar: 4, trainer }),
      first.peekTime(),
      position,
    );
    const next = resumed.next();
    expect(next).toMatchObject({ bar: 1, beat: 2, kind: 'beat', bpm: 71 });
  });
});

describe('gap click', () => {
  const gap = { enabled: true, play: 1, mute: 2 };
  const twoBeats = { bpm: 120, beatsPerBar: 2 };

  it('is off by default, two bars on and two off, so every tick sounds', () => {
    expect(defaultSettings().gap).toEqual({ enabled: false, play: 2, mute: 2 });
    const s = settings(twoBeats);
    expect(new TickScheduler(s, 0).until(8).every((tick) => tickSounds(tick, s))).toBe(true);
  });

  it('keeps every tick, bar and time, and only the sounding bars make a click', () => {
    const plain = new TickScheduler(settings(twoBeats), 0).until(6);
    const s = settings({ ...twoBeats, gap });
    const gapped = new TickScheduler(s, 0).until(6);
    expect(gapped.map((t) => t.time)).toEqual(plain.map((t) => t.time));
    expect(gapped.map((t) => [t.bar, t.beat, t.kind])).toEqual(
      plain.map((t) => [t.bar, t.beat, t.kind]),
    );
    expect(gapped.filter((t) => tickSounds(t, s)).map((t) => [t.bar, t.beat])).toEqual([
      [0, 0],
      [0, 1],
      [3, 0],
      [3, 1],
    ]);
    expect(gapped.filter((t) => !tickSounds(t, s)).map((t) => t.bar)).toEqual([
      1, 1, 2, 2, 4, 4, 5, 5,
    ]);
  });

  it('opens with sounding bars, and goes quiet from the bar after the ones that play', () => {
    const s = settings({ ...twoBeats, gap: { enabled: true, play: 2, mute: 1 } });
    const bars = new TickScheduler(s, 0).until(4).filter((t) => t.beat === 0);
    expect(bars.map((t) => tickSounds(t, s))).toEqual([true, true, false, true]);
  });

  it('is silent for drums too, whatever the sound', () => {
    const drums = settings({ ...twoBeats, sound: 'drums', gap });
    const ticks = new TickScheduler(drums, 0).until(2);
    expect(ticks.map((t) => tickSounds(t, drums))).toEqual([true, true, false, false]);
  });

  it('leaves the speed trainer alone', () => {
    const trainer = { enabled: true, stepBpm: 60, everyBars: 1, maxBpm: 240 };
    const plain = new TickScheduler(settings({ bpm: 60, beatsPerBar: 1, trainer }), 0).until(3);
    const gapped = new TickScheduler(settings({ bpm: 60, beatsPerBar: 1, trainer, gap }), 0).until(
      3,
    );
    expect(gapped.map((t) => [t.time, t.bpm])).toEqual(plain.map((t) => [t.time, t.bpm]));
    expect(gapped.map((t) => t.bpm)).toContain(240);
  });

  it('keeps counting bars from the same place when the tempo is changed while it runs', () => {
    const first = new TickScheduler(settings({ ...twoBeats, gap }), 0);
    first.until(3.2);
    const faster = settings({ ...twoBeats, bpm: 130, gap });
    const next = new TickScheduler(faster, first.peekTime(), first.position()).next();
    expect(next).toMatchObject({ bar: 3, beat: 1 });
    expect(tickSounds(next, faster)).toBe(true);
  });
});
