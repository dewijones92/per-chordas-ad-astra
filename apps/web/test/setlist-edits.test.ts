import {
  ChangedElsewhereError,
  CoreRepo,
  RejectedError,
  type Setlist,
  type Setlists,
  type Slug,
} from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ChangedApiError } from '../src/api/errors.ts';
import {
  applySetlistEdit,
  SaveOrder,
  saveSetlistEdit,
  setlistEditText,
  type SetlistEdit,
  type SetlistsStore,
} from '../src/setlists/edits.ts';
import { createHeldEdits, HELD_EDITS_KEY, heldEdits } from '../src/setlists/held-edits.ts';
import { MemoryFileStore } from '../src/storage/idb-store.ts';
import { strings } from '../src/strings.ts';

const list = (id: string, name: string, pieceIds: string[] = []): Setlist => ({
  id,
  name,
  pieceIds: pieceIds as Slug[],
});
const lists = (...setlists: Setlist[]): Setlists => ({ setlists });
const addSetlist = (added: Setlist): SetlistEdit => ({ kind: 'add', list: added });
const renameSetlist = (seen: Setlist, name: string): SetlistEdit => ({
  kind: 'rename',
  list: seen,
  name,
});
const deleteSetlist = (seen: Setlist): SetlistEdit => ({ kind: 'delete', list: seen });
const movePiece = (
  seen: Setlist,
  piece: { id: Slug; title: string },
  delta: number,
): SetlistEdit => ({ kind: 'move', list: seen, piece, delta });

describe('saving one change to the setlists', () => {
  let repo: CoreRepo;
  let elsewhere: (() => Promise<unknown>) | null;
  let store: SetlistsStore;

  beforeEach(async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    repo = new CoreRepo({ store: new MemoryFileStore() });
    for (const title of ['Alpha', 'Beta', 'Gamma']) await repo.createPiece({ title });
    elsewhere = null;
    store = {
      putSetlists: async (next, basedOn) => {
        const meanwhile = elsewhere;
        elsewhere = null;
        await meanwhile?.();
        try {
          return await repo.putSetlists({ ...next, basedOn });
        } catch (error) {
          if (error instanceof RejectedError) throw new ApiError(422, error.message);
          if (!(error instanceof ChangedElsewhereError)) throw error;
          throw new ChangedApiError(error.message, error.current);
        }
      },
    };
  });
  afterEach(() => {
    heldEdits.clear();
    vi.restoreAllMocks();
  });

  it('keeps a setlist another tab made after this one was opened', async () => {
    const seen = lists();
    await repo.putSetlists(lists(list('gig', 'Gig')));
    const outcome = await saveSetlistEdit(store, addSetlist(list('warm', 'Warm-ups')), seen);
    expect(outcome.kind).toBe('saved');
    expect(await repo.getSetlists()).toEqual(lists(list('gig', 'Gig'), list('warm', 'Warm-ups')));
  });

  it('looks again when another tab saves between its look and its save', async () => {
    const warm = list('warm', 'Warm-ups');
    await repo.putSetlists(lists(warm));
    elsewhere = () => repo.putSetlists(lists(warm, list('gig', 'Gig')));
    const outcome = await saveSetlistEdit(store, renameSetlist(warm, 'Daily'), lists(warm));
    expect(outcome).toEqual({
      kind: 'saved',
      lists: lists(list('warm', 'Daily'), list('gig', 'Gig')),
    });
    expect(await repo.getSetlists()).toEqual(outcome.lists);
  });

  it.each([
    ['a rename', (seen: Setlist) => renameSetlist(seen, 'Mine')],
    ['a delete', (seen: Setlist) => deleteSetlist(seen)],
    ['a move', (seen: Setlist) => movePiece(seen, { id: 'beta' as Slug, title: 'Beta' }, -1)],
  ])(
    'holds %s back when that same setlist was changed elsewhere, and writes nothing',
    async (_name, edit) => {
      const seen = list('warm', 'Warm-ups', ['alpha', 'beta']);
      const newer = lists(list('warm', 'Theirs', ['alpha', 'beta', 'gamma']));
      await repo.putSetlists(newer);
      const outcome = await saveSetlistEdit(store, edit(seen), lists(seen));
      expect(outcome).toEqual({ kind: 'held', lists: newer });
      expect(await repo.getSetlists()).toEqual(newer);
    },
  );

  it('does a held change on top of the newest version when asked again', async () => {
    const seen = list('warm', 'Warm-ups', ['alpha', 'beta']);
    const newer = lists(list('warm', 'Warm-ups', ['alpha', 'beta', 'gamma']));
    await repo.putSetlists(newer);
    const move = movePiece(seen, { id: 'beta' as Slug, title: 'Beta' }, -1);
    expect((await saveSetlistEdit(store, move, lists(seen))).kind).toBe('held');
    const again = await saveSetlistEdit(store, move, newer);
    expect(again.lists).toEqual(lists(list('warm', 'Warm-ups', ['beta', 'alpha', 'gamma'])));
  });

  it('keeps a held change on the list until its save is answered, also when that save fails', async () => {
    const warm = list('warm', 'Warm-ups');
    await repo.putSetlists(lists(warm));
    heldEdits.add(renameSetlist(warm, 'Daily'));
    const kept = heldEdits.getSnapshot();
    elsewhere = () => Promise.reject(new Error('offline'));
    const failed = await heldEdits.doAgain(store, lists(warm));
    expect(failed).toMatchObject({ lists: lists(warm), stopped: true });
    expect(failed.problems.join()).toContain('offline');
    expect(heldEdits.getSnapshot()).toEqual(kept);

    const again = heldEdits.doAgain(store, lists(warm));
    expect(heldEdits.getSnapshot()).toEqual(kept);
    expect(await again).toEqual({
      lists: lists(list('warm', 'Daily')),
      problems: [],
      stopped: false,
    });
    expect(heldEdits.getSnapshot()).toEqual([]);
  });

  it('keeps a held change when its setlist was changed elsewhere once more, and hands back the newest', async () => {
    const newer = lists(list('warm', 'Theirs'));
    await repo.putSetlists(newer);
    const seen = list('warm', 'Warm-ups');
    heldEdits.add(renameSetlist(seen, 'Daily'));
    expect((await heldEdits.doAgain(store, lists(seen))).lists).toEqual(newer);
    expect(heldEdits.getSnapshot()).toHaveLength(1);
    const done = await heldEdits.doAgain(store, newer);
    expect(done.lists).toEqual(lists(list('warm', 'Daily')));
    expect(heldEdits.getSnapshot()).toEqual([]);
  });

  it('carries on with the next held change when the store refuses the first, and says which was not saved', async () => {
    const warm = list('warm', 'Warm-ups');
    await repo.putSetlists(lists(warm));
    const impossible = renameSetlist(list('old', 'Old', ['deleted-piece']), 'Older');
    heldEdits.add(impossible);
    heldEdits.add(renameSetlist(warm, 'Daily'));

    const done = await heldEdits.doAgain(store, lists(warm));

    expect(await repo.getSetlists()).toEqual(lists(list('warm', 'Daily')));
    expect(done.lists).toEqual(lists(list('warm', 'Daily')));
    expect(done.stopped).toBe(false);
    const what = setlistEditText(impossible);
    const why = 'Unknown piece(s): deleted-piece';
    expect(done.problems).toEqual([strings.setlistEdits.notSaved(what, why)]);
    expect(heldEdits.getSnapshot()).toEqual([impossible]);
  });

  it('stops at a lost connection, keeps what was not sent, and hands back what was saved', async () => {
    const warm = list('warm', 'Warm-ups');
    const gig = list('gig', 'Gig');
    await repo.putSetlists(lists(warm, gig));
    const second = renameSetlist(gig, 'Concert');
    const third = deleteSetlist(gig);
    [renameSetlist(warm, 'Daily'), second, third].forEach(heldEdits.add);
    let puts = 0;
    const flaky: SetlistsStore = {
      putSetlists: (next, basedOn) => {
        puts += 1;
        if (puts > 1) return Promise.reject(new Error('offline'));
        return store.putSetlists(next, basedOn);
      },
    };

    const done = await heldEdits.doAgain(flaky, lists(warm, gig));

    expect(puts).toBe(2);
    expect(done.stopped).toBe(true);
    expect(done.lists).toEqual(lists(list('warm', 'Daily'), gig));
    expect(heldEdits.getSnapshot()).toEqual([second, third]);
  });

  it('adds a setlist only once when its first try had landed after all', async () => {
    const gig = list('gig', 'Gig');
    const landed = lists(gig, list('warm', 'Warm-ups'));
    await repo.putSetlists(landed);
    const outcome = await saveSetlistEdit(store, addSetlist(gig), lists());
    expect(outcome).toEqual({ kind: 'saved', lists: landed });
  });

  it('brings a setlist back that was deleted elsewhere when its rename is asked for again', async () => {
    const seen = list('warm', 'Warm-ups', ['alpha']);
    const rename = renameSetlist(seen, 'Daily');
    expect((await saveSetlistEdit(store, rename, lists(seen))).kind).toBe('held');
    expect((await saveSetlistEdit(store, rename, lists())).lists).toEqual(
      lists(list('warm', 'Daily', ['alpha'])),
    );
  });

  it('raises no alarm for this tab’s own quick changes to one setlist', async () => {
    const order = new SaveOrder();
    let shown = lists(list('warm', 'Warm-ups', ['alpha', 'beta', 'gamma']));
    await repo.putSetlists(shown);
    const change = (edit: SetlistEdit) => {
      const seen = shown;
      shown = applySetlistEdit(edit, seen);
      return order.run(() => saveSetlistEdit(store, edit, seen));
    };
    const warm = () => shown.setlists[0] ?? list('none', 'None');
    const gamma = { id: 'gamma' as Slug, title: 'Gamma' };
    const outcomes = await Promise.all([
      change(movePiece(warm(), gamma, -1)),
      change(movePiece(warm(), gamma, -1)),
      change(renameSetlist(warm(), 'Daily')),
      change(movePiece(warm(), gamma, 1)),
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect(await repo.getSetlists()).toEqual(
      lists(list('warm', 'Daily', ['alpha', 'gamma', 'beta'])),
    );
  });

  it('passes an ordinary failure on, and the next change still runs', async () => {
    const order = new SaveOrder();
    const failing = order.run(() => Promise.reject(new Error('offline')));
    const next = order.run(() => Promise.resolve('saved'));
    await expect(failing).rejects.toThrow('offline');
    expect(await next).toBe('saved');
  });
});

describe('the changes that were held back', () => {
  it('wait until they are done again or dropped', () => {
    const listener = vi.fn();
    const stop = heldEdits.subscribe(listener);
    const edit = deleteSetlist(list('warm', 'Warm-ups'));
    heldEdits.add(edit);
    expect(heldEdits.getSnapshot()).toEqual([edit]);
    heldEdits.clear();
    expect(heldEdits.getSnapshot()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('are still there after a reload of the tab, and can be named and done', () => {
    const warm = list('warm', 'Warm-ups', ['alpha', 'beta']);
    const beta = { id: 'beta' as Slug, title: 'Beta' };
    const edits = [
      addSetlist(list('gig', 'Gig')),
      renameSetlist(warm, 'Daily'),
      movePiece(warm, beta, -1),
      deleteSetlist(warm),
    ];
    const before = createHeldEdits();
    edits.forEach(before.add);

    const after = createHeldEdits();
    const kept = after.getSnapshot();
    expect(kept).toEqual(edits);
    expect(kept.map(setlistEditText)).toEqual([
      strings.setlistEdits.add('Gig'),
      strings.setlistEdits.rename('Warm-ups', 'Daily'),
      strings.setlistEdits.move('Beta', 'Warm-ups'),
      strings.setlistEdits.remove('Warm-ups'),
    ]);
    const done = kept.slice(0, 3).reduce((now, edit) => applySetlistEdit(edit, now), lists(warm));
    expect(done).toEqual(lists(list('warm', 'Daily', ['beta', 'alpha']), list('gig', 'Gig')));

    before.clear();
    after.clear();
    expect(sessionStorage.getItem(HELD_EDITS_KEY)).toBeNull();
  });

  it('remember which store refused them, and can be read without that', () => {
    const old = renameSetlist(list('warm', 'Warm-ups'), 'Daily');
    const kept = [old, { ...old, backend: 'local' }];
    sessionStorage.setItem(HELD_EDITS_KEY, JSON.stringify(kept));
    const held = createHeldEdits();
    expect(held.getSnapshot()).toEqual(kept);
    held.clear();
  });
});
