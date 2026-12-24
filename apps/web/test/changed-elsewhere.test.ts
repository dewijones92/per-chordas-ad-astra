import { versionOf } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHANGED_ELSEWHERE_KEY,
  createChangedElsewhere,
  type Refusal,
} from '../src/sync/changed-elsewhere.ts';

const entry: Refusal = {
  pieceId: 'etude',
  field: 'notes',
  mine: 'my notes',
  theirs: 'their notes',
  version: versionOf('their notes'),
};

const asksBeforeClosing = () => {
  const closing = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(closing);
  return closing.defaultPrevented;
};

describe('what this tab has not saved because it was changed elsewhere', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('is still there after a reload of the tab, with what was typed since', () => {
    const before = createChangedElsewhere();
    before.put(entry);
    before.setMine('etude', 'notes', 'my notes, longer');

    const after = createChangedElsewhere();
    expect(after.get('etude', 'notes')).toEqual({
      ...entry,
      mine: 'my notes, longer',
      earlier: [],
    });
    before.drop('etude', 'notes');
    after.drop('etude', 'notes');
  });

  it('holds one entry for each field, the newest refusal', () => {
    const store = createChangedElsewhere();
    store.put(entry);
    store.put({ ...entry, field: 'tags' });
    store.put({ ...entry, theirs: 'newer still' });
    expect(store.getSnapshot().map((u) => [u.field, u.theirs])).toEqual([
      ['tags', 'their notes'],
      ['notes', 'newer still'],
    ]);
    store.forgetPiece('etude');
    expect(store.getSnapshot()).toEqual([]);
    expect(sessionStorage.getItem(CHANGED_ELSEWHERE_KEY)).toBeNull();
  });

  it('keeps both when the box holds newer text than the save that was refused', () => {
    const store = createChangedElsewhere();
    store.setMine('etude', 'notes', 'typed later');
    store.put(entry);
    expect(store.get('etude', 'notes')).toMatchObject({
      mine: 'typed later',
      earlier: ['my notes'],
    });

    store.swapMine('etude', 'notes', 'my notes');
    expect(store.get('etude', 'notes')).toMatchObject({
      mine: 'my notes',
      earlier: ['typed later'],
    });

    store.put({ ...entry, theirs: 'newer still' });
    expect(store.get('etude', 'notes')).toMatchObject({
      mine: 'my notes',
      earlier: ['typed later'],
      theirs: 'newer still',
    });
    store.drop('etude', 'notes');
  });

  it('puts the refused text in the box when the box holds only what is stored', () => {
    const store = createChangedElsewhere();
    store.setMine('etude', 'notes', 'their notes');
    store.put(entry);
    expect(store.get('etude', 'notes')).toMatchObject({ mine: 'my notes', earlier: [] });
    store.drop('etude', 'notes');
  });

  it('keeps the entries it can read when one of them is damaged', () => {
    const good = { ...entry, earlier: [] };
    const newer = { ...good, field: 'tags', backend: 'drive' };
    const kept = [{ field: 'notes' }, good, newer];
    sessionStorage.setItem(CHANGED_ELSEWHERE_KEY, JSON.stringify(kept));
    const store = createChangedElsewhere();
    expect(store.getSnapshot()).toEqual([good, newer]);
    store.forgetPiece('etude');
  });

  it('asks before the tab is closed only while something is not settled', () => {
    const store = createChangedElsewhere();
    expect(asksBeforeClosing()).toBe(false);
    store.put(entry);
    expect(asksBeforeClosing()).toBe(true);
    store.drop('etude', 'notes');
    expect(asksBeforeClosing()).toBe(false);
  });

  it('tells its listeners, and starts empty when what was kept cannot be read', () => {
    sessionStorage.setItem(CHANGED_ELSEWHERE_KEY, '{not json');
    const store = createChangedElsewhere();
    expect(store.getSnapshot()).toEqual([]);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.setMine('etude', 'notes', 'nothing to change');
    expect(listener).not.toHaveBeenCalled();
    store.put(entry);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.drop('etude', 'notes');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
