import { PieceKey, type MusicRef } from '@pcaa/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { api } from '../api/client.ts';
import { writtenKeyOf, type WrittenKey } from './key-story.ts';
import { readScore } from './load.ts';
import type { ScoreModel } from './model.ts';

const STORAGE_KEY = 'pcaa.written-keys.v1';
const Stored = z.record(z.string(), PieceKey.extend({ changes: z.boolean() }));

let keys: Map<string, WrittenKey | null> | null = null;
let revision = 0;
let queue: Promise<void> = Promise.resolve();
const asked = new Set<string>();
const watchers = new Set<() => void>();

const idOf = (pieceId: string, file: string): string => `${pieceId}/${file}`;

function allKeys(): Map<string, WrittenKey | null> {
  if (keys) return keys;
  keys = new Map();
  try {
    const stored = Stored.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
    if (stored.success) keys = new Map(Object.entries(stored.data));
  } catch (error) {
    console.info('dewidebug written keys could not be read back', { error: String(error) });
  }
  return keys;
}

function setKey(id: string, key: WrittenKey | null): void {
  const known = allKeys();
  const before = known.get(id);
  if (before !== undefined && JSON.stringify(before) === JSON.stringify(key)) return;
  known.set(id, key);
  revision += 1;
  try {
    const readable = [...known].filter(([, value]) => value !== null);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(readable)));
  } catch (error) {
    console.info('dewidebug written keys could not be kept', { error: String(error) });
  }
  for (const watcher of watchers) watcher();
}

export function noteWrittenKey(
  pieceId: string,
  file: string,
  score: Pick<ScoreModel, 'format' | 'keys'>,
): void {
  const id = idOf(pieceId, file);
  asked.add(id);
  setKey(id, writtenKeyOf(score));
}

export function knownWrittenKey(pieceId: string, file: string): WrittenKey | null | undefined {
  return allKeys().get(idOf(pieceId, file));
}

async function readWrittenKey(pieceId: string, file: string): Promise<void> {
  const id = idOf(pieceId, file);
  try {
    noteWrittenKey(pieceId, file, readScore(await api.readFile(pieceId, file)).score);
  } catch (error) {
    console.info('dewidebug written key could not be read', {
      pieceId,
      file,
      error: String(error),
    });
    asked.delete(id);
    if (knownWrittenKey(pieceId, file) === undefined) setKey(id, null);
  }
}

export function askForWrittenKey(pieceId: string, file: string): void {
  const id = idOf(pieceId, file);
  if (asked.has(id)) return;
  asked.add(id);
  queue = queue.then(() => readWrittenKey(pieceId, file));
}

const watchKeys = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};

const keysRevision = (): number => revision;

export function useWrittenKeys(
  pieceId: string,
  versions: readonly Pick<MusicRef, 'file'>[],
  isAsking: boolean,
): (WrittenKey | null | undefined)[] {
  useSyncExternalStore(watchKeys, keysRevision);
  const files = JSON.stringify(versions.map(({ file }) => file));
  useEffect(() => {
    if (!isAsking) return;
    for (const file of z.array(z.string()).parse(JSON.parse(files)))
      askForWrittenKey(pieceId, file);
  }, [pieceId, files, isAsking]);
  return versions.map(({ file }) => knownWrittenKey(pieceId, file));
}
