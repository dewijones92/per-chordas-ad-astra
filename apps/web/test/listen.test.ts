import { Piece } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Client from '../src/api/client.ts';
import { cardHref, versionsHref } from '../src/piece/piece-href.ts';
import { installFakeAudio, ONE_KEY_PIANO, type FakeAudio } from './fake-audio.ts';

const readFile = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Client>()),
  api: { readFile },
}));

const START_LEAD = 0.06;
const OPENED_AT = 1;

const file = {
  format: 'pcaa-performance',
  version: 1,
  title: 'Waltz',
  origin: 'from-score',
  piano: 'salamander-v3',
  seconds: 4,
  room: 0.2,
  level: 1,
  limiter: [],
  columns: ['start', 'end', 'pitch', 'velocity'],
  notes: [
    [0.1, 1, 60, 80],
    [0.699977, 1.5, 62, 80],
  ],
};

describe('listening to a version', () => {
  let audio: FakeAudio;

  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    audio = installFakeAudio(OPENED_AT, ONE_KEY_PIANO);
    readFile.mockResolvedValue(new TextEncoder().encode(JSON.stringify(file)));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    readFile.mockReset();
  });

  const listening = async () => {
    vi.resetModules();
    const { Listening } = await import('../src/music/listen.ts');
    return new Listening('waltz', {
      file: 'waltz.mxl' as Piece['music'][number]['file'],
      performance: 'waltz.performance.json' as Piece['music'][number]['file'],
      transpose: 0,
    });
  };
  const runUntil = (time: number) => {
    while (audio.clock.now < time) {
      audio.clock.now += 0.025;
      audio.handle.pump?.();
    }
  };
  const playing = async () => {
    const listen = await listening();
    listen.start();
    await vi.waitFor(() => {
      expect(listen.now().phase).toBe('playing');
    });
    return listen;
  };

  it('starts every key exactly where the list says, counted from one moment', async () => {
    const listen = await playing();
    expect(listen.now()).toMatchObject({ plays: 'from-score', length: 4 });
    runUntil(OPENED_AT + 1);
    const zero = OPENED_AT + START_LEAD;
    expect(audio.sampleStarts).toHaveLength(2);
    expect(audio.sampleStarts[0]).toBeCloseTo(zero + 0.1, 9);
    expect(audio.sampleStarts[1]).toBeCloseTo(zero + 30_869 / 44_100, 9);
    listen.stop();
    expect(listen.now().phase).toBe('idle');
  });

  it('jumps to a whole sample, and goes on from there after a stop', async () => {
    const listen = await playing();
    listen.seek(0.33333);
    const { position } = listen.now();
    expect(position * 44_100).toBeCloseTo(Math.round(position * 44_100), 6);
    listen.stop();
    expect(listen.now().position).toBeCloseTo(position, 2);
  });

  it('glides to a softer level when the key is moved while it plays, and back again', async () => {
    const listen = await playing();
    runUntil(OPENED_AT + 0.5);
    const movedAt = audio.clock.now + START_LEAD;
    listen.setTranspose(5);
    const levels = audio.gains.map((g) => ({
      sets: vi.mocked(g.gain.setValueAtTime).mock.calls,
      lines: vi.mocked(g.gain.linearRampToValueAtTime).mock.calls,
    }));
    const softer = levels.find(({ lines }) => lines.some(([level]) => level === 0.8));
    expect(softer?.sets).toEqual([[1, OPENED_AT + START_LEAD]]);
    expect(softer?.lines.map(([level]) => level)).toEqual([1, 0.8]);
    expect(softer?.lines[1]?.[1]).toBeCloseTo(movedAt, 9);
    listen.setTranspose(0);
    expect(softer?.lines.at(-1)?.[0]).toBe(1);
    listen.stop();
  });

  it('is back at the start when the music has ended', async () => {
    const listen = await playing();
    runUntil(OPENED_AT + 4.2);
    expect(listen.now()).toMatchObject({ phase: 'idle', position: 0 });
  });

  it('knows how often the sound stuttered, and forgets that when it starts again', async () => {
    const listen = await playing();
    audio.playbackStats.underrunEvents = 2;
    audio.playbackStats.underrunDuration = 0.1;
    runUntil(OPENED_AT + 3.2);
    expect(listen.now().stutters).toBe(2);
    listen.stop();
    listen.start();
    expect(listen.now().stutters).toBe(0);
    listen.stop();
  });

  it('still says how often the sound stuttered when it was stopped within seconds', async () => {
    const listen = await playing();
    audio.playbackStats.underrunEvents = 2;
    audio.playbackStats.underrunDuration = 0.1;
    runUntil(OPENED_AT + 1);
    listen.stop();
    expect(listen.now()).toMatchObject({ phase: 'idle', stutters: 2 });
  });

  it('plays nothing when it was stopped while it was getting ready', async () => {
    const listen = await listening();
    listen.start();
    listen.stop();
    await listen.playedNotes();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(listen.now().phase).toBe('idle');
    expect(audio.sampleStarts).toEqual([]);
  });
});

describe('where a card in the library goes', () => {
  const piece = (...files: string[]) =>
    Piece.parse({
      id: 'waltz',
      title: 'Waltz',
      music: files.map((file) => ({ file, name: file })),
      createdAt: '2026-10-07T12:00:00.000Z',
      updatedAt: '2026-10-07T12:00:00.000Z',
    });

  it('is the choice of versions when there is one to make, and the piece when there is not', () => {
    expect(cardHref(piece('a.mxl', 'b.mxl'))).toBe(versionsHref('waltz'));
    expect(cardHref(piece('a.mxl'))).toBe('/piece/waltz');
    expect(cardHref(piece())).toBe('/piece/waltz');
  });
});
