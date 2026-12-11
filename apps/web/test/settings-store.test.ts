import { afterEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/metronome/scheduler.ts';
import { loadSettings, reconcile, saveSettings } from '../src/metronome/settings-store.ts';

const iso = (ms: number) => new Date(ms).toISOString();

describe('metronome settings store', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('round-trips stamped settings through localStorage', () => {
    const settings = { ...defaultSettings(), bpm: 132, beatsPerBar: 3 };
    saveSettings({ settings, at: 1234 });
    expect(loadSettings()).toEqual({ settings, at: 1234 });
  });

  it('reads the old unstamped key as never synced', () => {
    localStorage.setItem('pcaa.metronome.v1', JSON.stringify({ ...defaultSettings(), bpm: 101 }));
    expect(loadSettings()).toEqual({ settings: { ...defaultSettings(), bpm: 101 }, at: 0 });
  });

  it('falls back to defaults for missing or corrupt data, and clamps tempo', () => {
    expect(loadSettings()).toEqual({ settings: defaultSettings(), at: 0 });
    localStorage.setItem('pcaa.metronome.v2', '{not json');
    expect(loadSettings().settings).toEqual(defaultSettings());
    localStorage.setItem(
      'pcaa.metronome.v2',
      JSON.stringify({ settings: { bpm: 9999, trainer: { enabled: true } }, at: 5 }),
    );
    const loaded = loadSettings();
    expect(loaded.settings.bpm).toBe(400);
    expect(loaded.settings.trainer).toMatchObject({ enabled: true, stepBpm: 5 });
    expect(loaded.at).toBe(5);
    localStorage.setItem('pcaa.metronome.v2', JSON.stringify({ settings: { bpm: 'fast' } }));
    expect(loadSettings()).toEqual({ settings: defaultSettings(), at: 0 });
  });

  it('heals a stored speed trainer the schema would refuse, so nothing is held back from syncing', () => {
    const store = (trainer: unknown) => {
      localStorage.setItem(
        'pcaa.metronome.v2',
        JSON.stringify({ settings: { ...defaultSettings(), trainer }, at: 7 }),
      );
    };
    store({ enabled: true, stepBpm: 5000, everyBars: 0, maxBpm: 9999 });
    expect(loadSettings().settings.trainer).toEqual({
      enabled: true,
      stepBpm: 40,
      everyBars: 1,
      maxBpm: 400,
    });
    store({ enabled: true, stepBpm: 'fast', everyBars: null, maxBpm: 3 });
    expect(loadSettings().settings.trainer).toEqual({
      enabled: true,
      stepBpm: 5,
      everyBars: 4,
      maxBpm: 20,
    });
    store({ enabled: false, stepBpm: 12, everyBars: 8, maxBpm: 200 });
    expect(loadSettings().settings.trainer).toEqual({
      enabled: false,
      stepBpm: 12,
      everyBars: 8,
      maxBpm: 200,
    });
  });

  it('gives settings saved before the gap click the default gap, off, two bars on and two off', () => {
    const { gap: _gap, ...before } = { ...defaultSettings(), bpm: 111 };
    localStorage.setItem('pcaa.metronome.v2', JSON.stringify({ settings: before, at: 9 }));
    expect(loadSettings()).toEqual({
      settings: { ...defaultSettings(), bpm: 111, gap: { enabled: false, play: 2, mute: 2 } },
      at: 9,
    });
  });

  it('keeps a chosen gap, fills in what a partial one lacks, and drops one that makes no sense', () => {
    const store = (gap: unknown) => {
      localStorage.setItem(
        'pcaa.metronome.v2',
        JSON.stringify({ settings: { ...defaultSettings(), gap }, at: 3 }),
      );
    };
    store({ enabled: true, play: 3, mute: 1 });
    expect(loadSettings().settings.gap).toEqual({ enabled: true, play: 3, mute: 1 });
    store({ enabled: true });
    expect(loadSettings().settings.gap).toEqual({ enabled: true, play: 2, mute: 2 });
    store({ enabled: true, play: 0, mute: 99 });
    expect(loadSettings().settings.gap).toEqual({ enabled: false, play: 2, mute: 2 });
    store('quiet');
    expect(loadSettings().settings.gap).toEqual({ enabled: false, play: 2, mute: 2 });
  });
});

describe('reconcile with the data repo', () => {
  const fast = { ...defaultSettings(), bpm: 140 };
  const slow = { ...defaultSettings(), bpm: 60 };

  it('does nothing when neither side has ever been changed', () => {
    expect(reconcile({ settings: defaultSettings(), at: 0 }, null, 99).kind).toBe('none');
  });

  it('pushes this browser’s settings when the repo has none, stamping old ones now', () => {
    expect(reconcile({ settings: fast, at: 0 }, null, 99)).toEqual({
      kind: 'push',
      save: { settings: fast, at: 99 },
    });
    expect(reconcile({ settings: fast, at: 50 }, null, 99)).toEqual({
      kind: 'push',
      save: { settings: fast, at: 50 },
    });
  });

  it('adopts newer settings from the repo, including over an unstamped browser', () => {
    expect(
      reconcile({ settings: fast, at: 0 }, { metronome: slow, updatedAt: iso(1000) }, 99),
    ).toEqual({ kind: 'adopt', stamped: { settings: slow, at: 1000 } });
  });

  it('treats a gap change as a change worth pushing', () => {
    const quiet = { ...fast, gap: { enabled: true, play: 1, mute: 1 } };
    expect(
      reconcile({ settings: quiet, at: 2000 }, { metronome: fast, updatedAt: iso(1000) }, 99),
    ).toEqual({ kind: 'push', save: { settings: quiet, at: 2000 } });
  });

  it('pushes a newer local change, and does nothing when both agree', () => {
    expect(
      reconcile({ settings: fast, at: 2000 }, { metronome: slow, updatedAt: iso(1000) }, 99),
    ).toEqual({ kind: 'push', save: { settings: fast, at: 2000 } });
    expect(
      reconcile({ settings: slow, at: 2000 }, { metronome: slow, updatedAt: iso(1000) }, 99).kind,
    ).toBe('none');
    expect(
      reconcile({ settings: slow, at: 1000 }, { metronome: slow, updatedAt: iso(1000) }, 99).kind,
    ).toBe('none');
  });
});
