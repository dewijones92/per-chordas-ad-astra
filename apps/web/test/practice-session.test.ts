import { describe, expect, it } from 'vitest';
import {
  LOG_IDLE_MS,
  LOG_MIN_MS,
  PlayAlongLog,
  PlayAlongPractice,
} from '../src/music/practice-session.ts';

const target = { pieceId: 'gran-vals', name: 'Gran Vals', baseBpm: 190 };
const T0 = Date.parse('2026-10-24T10:00:00.000Z');

describe('PlayAlongLog', () => {
  it('logs only the time actually played, with the loops and the top speed', () => {
    const log = new PlayAlongLog();
    log.play(T0, 0.6);
    log.noteLoop('bars 12–16');
    log.noteSpeed(0.75);
    log.pause(T0 + 50_000);
    log.play(T0 + 200_000, 0.75);
    log.noteLoop('bars 12–16');
    log.pause(T0 + 230_000);
    expect(log.played(T0 + 999_999)).toBe(80_000);
    expect(log.take(T0 + 240_000, target)).toEqual({
      pieceId: 'gran-vals',
      startedAt: '2026-10-24T10:00:00.000Z',
      durationSec: 80,
      bpm: 143,
      note: 'Play-along: Gran Vals, looped bars 12–16, up to 75% speed',
    });
    expect(log.take(T0 + 300_000, target)).toBeNull();
  });

  it('adds how many whole rounds of each stretch were looped, and starts counting afresh next time', () => {
    const log = new PlayAlongLog();
    log.play(T0, 0.6);
    log.noteLoop('bars 12–16');
    log.notePass('bars 12–16');
    log.notePass('bars 12–16');
    log.notePass('bar 3 beat 2 – bar 4 beat 1');
    log.noteLoop('bars 1–2');
    log.pause(T0 + 90_000);
    expect(log.take(T0 + 100_000, target)?.note).toBe(
      'Play-along: Gran Vals, looped bars 12–16 ×2, bar 3 beat 2 – bar 4 beat 1 ×1, bars 1–2, up to 60% speed',
    );
    log.play(T0 + 200_000, 0.6);
    log.noteLoop('bars 12–16');
    log.pause(T0 + 290_000);
    expect(log.take(T0 + 300_000, target)?.note).toBe(
      'Play-along: Gran Vals, looped bars 12–16, up to 60% speed',
    );
  });

  it('is due after two minutes paused, once a minute has been played', () => {
    const log = new PlayAlongLog();
    log.play(T0, 1);
    expect(log.due(T0 + LOG_MIN_MS + LOG_IDLE_MS)).toBe(false);
    log.pause(T0 + LOG_MIN_MS);
    expect(log.due(T0 + LOG_MIN_MS + LOG_IDLE_MS - 1)).toBe(false);
    expect(log.due(T0 + LOG_MIN_MS + LOG_IDLE_MS)).toBe(true);
  });

  it('does not log under a minute, and resets either way', () => {
    const log = new PlayAlongLog();
    log.play(T0, 1);
    log.pause(T0 + 59_000);
    expect(log.take(T0 + 60_000, target)).toBeNull();
    expect(log.played(T0 + 60_000)).toBe(0);
  });

  it('leaves the tempo out when the file has none or it is out of range', () => {
    const log = new PlayAlongLog();
    log.play(T0, 0.25);
    log.pause(T0 + 70_000);
    expect(log.take(T0 + 70_000, { ...target, baseBpm: 60 })?.bpm).toBeNull();
    log.play(T0, 1);
    log.pause(T0 + 70_000);
    expect(log.take(T0 + 70_000, { ...target, baseBpm: null })?.bpm).toBeNull();
  });
});

describe('PlayAlongPractice flushing while playing', () => {
  const fileA = { pieceId: 'gran-vals', file: 'gv.mscz', name: 'Gran Vals', baseBpm: 190 };

  it('keeps timing after a flush, so a hidden page that carries on playing is still counted', () => {
    const practice = new PlayAlongPractice();
    practice.attach(fileA, T0);
    practice.play(T0, 0.5);

    expect(practice.flush(T0 + 70_000)).toMatchObject({ durationSec: 70, bpm: 95 });
    expect(practice.flush(T0 + 140_000)).toMatchObject({
      startedAt: '2026-10-24T10:01:10.000Z',
      durationSec: 70,
      bpm: 95,
      note: 'Play-along: Gran Vals, up to 50% speed',
    });
  });

  it('does not start timing at a flush when it was paused', () => {
    const practice = new PlayAlongPractice();
    practice.attach(fileA, T0);
    practice.play(T0, 1);
    practice.pause(T0 + 70_000);

    expect(practice.flush(T0 + 80_000)).toMatchObject({ durationSec: 70 });
    expect(practice.flush(T0 + 200_000)).toBeNull();
  });
});

describe('PlayAlongPractice when a session could not be saved', () => {
  const fileA = { pieceId: 'gran-vals', file: 'gv.mscz', name: 'Gran Vals', baseBpm: 190 };
  const played = () => {
    const practice = new PlayAlongPractice();
    practice.attach(fileA, T0);
    practice.play(T0, 0.5);
    practice.pause(T0 + 70_000);
    return practice;
  };

  it('keeps the session to send again, once, with its own file name and numbers', () => {
    const practice = played();
    const session = practice.flush(T0 + 80_000);
    expect(session).toMatchObject({ durationSec: 70 });
    expect(practice.drainUnsent()).toEqual([]);
    if (!session) throw new Error('nothing to log');

    practice.restore(session);

    expect(practice.drainUnsent()).toEqual([session]);
    expect(practice.drainUnsent()).toEqual([]);
  });

  it('does not log the same minutes twice when more are played after a failed save', () => {
    const practice = played();
    const failed = practice.flush(T0 + 80_000);
    if (!failed) throw new Error('nothing to log');
    practice.restore(failed);
    practice.play(T0 + 100_000, 0.75);
    practice.pause(T0 + 170_000);

    const sent = [...practice.drainUnsent(), practice.flush(T0 + 180_000)];

    expect(sent).toHaveLength(2);
    expect(sent[0]).toBe(failed);
    expect(sent[1]).toMatchObject({ durationSec: 70, startedAt: '2026-10-24T10:01:40.000Z' });
    expect(practice.drainUnsent()).toEqual([]);
    expect(practice.flush(T0 + 400_000)).toBeNull();
  });

  it('keeps a failed session of the file that was switched away from, not the new file', () => {
    const practice = played();
    const fileB = { pieceId: 'gran-vals', file: 'alt.mscz', name: 'Alt', baseBpm: 120 };
    const failed = practice.attach(fileB, T0 + 90_000);
    if (!failed) throw new Error('nothing to log');
    practice.restore(failed);
    practice.play(T0 + 100_000, 1);
    practice.pause(T0 + 170_000);

    const [old] = practice.drainUnsent();
    const next = practice.flush(T0 + 180_000);

    expect(old?.note).toContain('Gran Vals');
    expect(next?.note).toContain('Alt');
  });

  it('is not due for the idle rule just because something is waiting to be sent', () => {
    const practice = played();
    const failed = practice.flush(T0 + 80_000);
    if (!failed) throw new Error('nothing to log');
    practice.restore(failed);

    expect(practice.due(T0 + 80_000 + LOG_IDLE_MS)).toBe(false);
    expect(practice.hasUnsent()).toBe(true);
  });
});

describe('PlayAlongPractice', () => {
  it('keeps one session across re-attaching the same file and flushes when switching files', () => {
    const practice = new PlayAlongPractice();
    const fileA = { pieceId: 'gran-vals', file: 'gv.mscz', name: 'Gran Vals', baseBpm: 190 };
    const fileB = { pieceId: 'gran-vals', file: 'alt.mscz', name: 'Alt', baseBpm: 120 };

    expect(practice.attach(fileA, T0)).toBeNull();
    practice.play(T0, 0.5);
    practice.pause(T0 + 40_000);

    expect(practice.attach(fileA, T0 + 45_000)).toBeNull();
    practice.play(T0 + 50_000, 0.75);
    practice.noteLoop('bars 1–2');
    practice.pause(T0 + 80_000);

    expect(practice.due(T0 + 80_000 + LOG_IDLE_MS)).toBe(true);
    expect(practice.attach(fileB, T0 + 90_000)).toMatchObject({
      pieceId: 'gran-vals',
      durationSec: 70,
      bpm: 143,
    });
    expect(practice.flush(T0 + 91_000)).toBeNull();
  });
});
