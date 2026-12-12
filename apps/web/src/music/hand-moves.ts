import type { NoteEdit } from '@pcaa/shared';
import { sideOfNote, type Hand, type Lanes } from './hands.ts';
import { noteKey, type ScoreNote } from './model.ts';
import type { PerfNote } from './performance.ts';

export type HandOverrides = Readonly<Record<string, Hand>>;

export type HandAction = 'other' | 'auto';
export type HandScope = 'note' | 'chord';

export interface HandNoteChange {
  note: string;
  hand: Hand | null;
}

export interface PickedHands {
  key: string;
  side: Hand;
  other: Hand;
  overridden: boolean;
  chord: string[];
  chordOverridden: string[];
}

export function pinsFor(
  notes: readonly PerfNote[],
  overrides: HandOverrides | undefined,
): Map<PerfNote, Hand> {
  const pins = new Map<PerfNote, Hand>();
  if (!overrides || Object.keys(overrides).length === 0) return pins;
  for (const n of notes) {
    if (!n.source) continue;
    const hand = overrides[noteKey(n.source)];
    if (hand !== undefined) pins.set(n, hand);
  }
  return pins;
}

interface Playing {
  key: string;
  note: PerfNote;
  source: ScoreNote;
}

function firstPlayings(notes: readonly PerfNote[]): Map<string, Playing> {
  const first = new Map<string, Playing>();
  for (const note of notes) {
    const source = note.source;
    if (!source) continue;
    const key = noteKey(source);
    const seen = first.get(key);
    if (!seen || note.start < seen.note.start) first.set(key, { key, note, source });
  }
  return first;
}

export function pickedHands(input: {
  notes: readonly PerfNote[];
  lanes: Lanes;
  overrides: HandOverrides;
  key: string;
}): PickedHands | null {
  const { lanes, overrides, key } = input;
  const first = firstPlayings(input.notes);
  const picked = first.get(key);
  if (!picked) return null;
  const side = sideOfNote(lanes, picked.note);
  const chord = [...first.values()]
    .filter(
      (p) =>
        p.source.measure === picked.source.measure &&
        Math.round(p.source.tick) === Math.round(picked.source.tick) &&
        sideOfNote(lanes, p.note) === side,
    )
    .sort((a, b) => a.note.pitch - b.note.pitch)
    .map((p) => p.key);
  return {
    key,
    side,
    other: side === 'right' ? 'left' : 'right',
    overridden: overrides[key] !== undefined,
    chord,
    chordOverridden: chord.filter((k) => overrides[k] !== undefined),
  };
}

export function handEdits(
  picked: PickedHands,
  action: HandAction,
  scope: HandScope,
): HandNoteChange[] {
  if (action === 'other') {
    const keys = scope === 'note' ? [picked.key] : picked.chord;
    return keys.map((note) => ({ note, hand: picked.other }));
  }
  const keys = scope === 'note' ? [picked.key] : picked.chordOverridden;
  return keys.map((note) => ({ note, hand: null }));
}

export function noteEdits(changes: readonly HandNoteChange[]): NoteEdit<Hand>[] {
  return changes.map((c) => ({ note: c.note, value: c.hand }));
}
