import { LearnKeyToggle, useLearnKey } from '../music/LearnKeyToggle.tsx';
import { startInLearnKey } from '../music/learn-key.ts';
import {
  LIBRARY_SORTS,
  foldersAt,
  formatStars,
  isInside,
  LibrarySort,
  newId,
  parseTags,
  piecesAt,
  type Piece,
  type SortChoice,
  type Setlist,
} from '@pcaa/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api } from '../api/client.ts';
import { sharedKey } from '../music/key-story.ts';
import { keyName } from '../music/keys.ts';
import { useWrittenKeys } from '../music/written-keys.ts';
import { cardHref } from '../piece/piece-href.ts';
import { backingTracks } from '../piece/version-checks.ts';
import { formatMinutes } from '../practice/timer.ts';
import { InstallApp } from '../pwa/InstallApp.tsx';
import {
  lastOpenedAt,
  readResume,
  rememberLibrarySort,
  savedLibrarySort,
} from '../resume/resume.ts';
import { membershipStatusText, useSetlistMembership } from '../setlists/membership.ts';
import { useSetlistEdits } from '../setlists/use-setlist-edits.ts';
import { useAccept } from '../ui/accept.ts';
import { said, type Said } from '../ui/said.ts';
import { useAsync } from '../ui/use-async.ts';
import { FindScore } from './FindScore.tsx';
import { folderAt } from './folder-route.ts';
import { FolderCards, FolderTrail } from './Folders.tsx';
import { HeldEdits } from './HeldEdits.tsx';
import { allTags, buildPieceIndex, filterPieces } from './search.ts';
import {
  ago,
  buildStats,
  NO_STATS,
  pickForMe,
  recentlyOpened,
  sortPieces,
  type PieceStats,
  type SortKey,
} from './sort.ts';
import { TodaySection } from './TodaySection.tsx';
import './library.css';
import { strings, tips, units } from '../strings.ts';

function NewPieceDialog({
  open,
  folder,
  onClose,
}: {
  open: boolean;
  folder: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [, navigate] = useLocation();
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [tags, setTags] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [music, setMusic] = useState<File | null>(null);
  const [musicNote, setMusicNote] = useState<Said | null>(null);
  const [uploaded, setUploaded] = useState<{ score: File | null; music: File | null }>({
    score: null,
    music: null,
  });
  const [busy, setBusy] = useState(false);
  const [learnKey, setLearnKey] = useLearnKey();
  const scoreAccept = useAccept('score');
  const musicAccept = useAccept('music');
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const chooseMusic = async (chosen: File | null) => {
    setMusic(chosen);
    setMusicNote(null);
    if (!chosen) return;
    const fallback = chosen.name.replace(/\.[^.]+$/, '');
    try {
      const { loadScore } = await import('../music/load.ts');
      const score = loadScore(new Uint8Array(await chosen.arrayBuffer()));
      console.info('dewidebug new piece music read', {
        file: chosen.name,
        title: score.title,
        composer: score.composer,
      });
      setTitle((t) => (t.trim() ? t : score.title || fallback));
      setArtist((a) => (a.trim() ? a : score.composer));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.warn('dewidebug new piece music unreadable', { file: chosen.name, error: message });
      setTitle((t) => (t.trim() ? t : fallback));
      setMusicNote(said(() => strings.newPiece.unreadable(message)));
    }
  };

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const draft = { title, artist, tags: parseTags(tags), ...(folder === '' ? {} : { folder }) };
      const id = createdId ?? (await api.createPiece(draft)).id;
      setCreatedId(id);
      if (file && uploaded.score !== file) {
        await api.uploadScore(id, file);
        setUploaded((u) => ({ ...u, score: file }));
      }
      if (music && uploaded.music !== music) {
        const ref = await api.uploadMusic(id, music);
        if (learnKey)
          await startInLearnKey(id, ref.file, new Uint8Array(await music.arrayBuffer()));
        setUploaded((u) => ({ ...u, music }));
      }
      console.info('dewidebug new piece created', {
        id,
        score: file?.name ?? null,
        music: music?.name ?? null,
      });
      navigate(`/piece/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog card" onClose={onClose} data-testid="new-piece-dialog">
      <FindScore
        learnKey={learnKey}
        onImported={(id) => {
          console.info('dewidebug new piece imported from a found score', { id });
          navigate(`/piece/${id}`);
        }}
      />
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2>{strings.newPiece.title}</h2>
        {folder !== '' && (
          <p className="muted small-print" data-testid="new-piece-folder">
            {strings.newPiece.intoFolder(folder)}
          </p>
        )}
        <label className="field">
          {strings.newPiece.pieceTitle}
          <input
            className="input"
            required
            autoFocus
            readOnly={createdId !== null}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            name="title"
          />
        </label>
        <label className="field">
          {strings.newPiece.artist}
          <input
            className="input"
            value={artist}
            onChange={(e) => {
              setArtist(e.target.value);
            }}
            name="artist"
          />
        </label>
        <label className="field">
          {strings.newPiece.tags}
          <input
            className="input"
            value={tags}
            placeholder={tips.library.tagsPlaceholder}
            onChange={(e) => {
              setTags(e.target.value);
            }}
            name="tags"
          />
        </label>
        <label className="field">
          {strings.newPiece.pdf}
          <input
            className="input"
            type="file"
            accept={scoreAccept}
            name="score"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
            }}
          />
        </label>
        <label className="field">
          {strings.newPiece.music}
          <input
            className="input"
            type="file"
            accept={musicAccept}
            name="music"
            onChange={(e) => {
              void chooseMusic(e.target.files?.[0] ?? null);
            }}
          />
        </label>
        {musicNote && <p className="muted small-print">{musicNote.text}</p>}
        <LearnKeyToggle on={learnKey} onChange={setLearnKey} />
        {error && <p className="error">{units.message(error)}</p>}
        {error && createdId && (
          <p className="muted">
            {strings.newPiece.createdButFailed}{' '}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                navigate(`/piece/${createdId}`);
              }}
            >
              {strings.newPiece.openAsIs}
            </button>
          </p>
        )}
        <div className="row">
          <button type="submit" className="btn primary" disabled={busy || title.trim() === ''}>
            {busy ? strings.newPiece.creating : strings.newPiece.create}
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            {strings.newPiece.cancel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function sortContext(sort: SortKey, piece: Piece, stats: PieceStats, now: number): string | null {
  switch (sort) {
    case 'added':
      return strings.library.added(ago(Date.parse(piece.createdAt), now));
    case 'edited':
      return strings.library.edited(ago(Date.parse(piece.updatedAt), now));
    case 'opened':
      return stats.lastOpenedAt === null
        ? strings.library.notOpened
        : strings.library.opened(ago(stats.lastOpenedAt, now));
    case 'setlist':
    case 'title':
    case 'artist':
    case 'practised':
    case 'neglected':
    case 'most-practised':
    case 'tempo':
      return null;
  }
}

function PieceCard({
  piece,
  stats,
  sort,
  now,
  practiceKnown,
  setlist,
  folder,
  onPin,
  onMove,
  onRemove,
}: {
  piece: Piece;
  stats: PieceStats;
  sort: SortKey;
  now: number;
  practiceKnown: boolean;
  setlist: Setlist | null;
  folder: string | null;
  onPin: () => void;
  onMove: ((delta: -1 | 1) => void) | null;
  onRemove: () => void;
}) {
  const context = sortContext(sort, piece, stats, now);
  const stars = piece.source?.rating?.stars ?? null;
  const tracks = backingTracks(piece).length;
  const written = useWrittenKeys(piece.id, piece.music, false);
  const key = sharedKey(piece.music, written, piece.originalKey);
  return (
    <li className={`piece-card card${piece.pinned ? ' pinned' : ''}`} data-testid="piece-card">
      <button
        type="button"
        className="card-pin"
        aria-pressed={piece.pinned}
        aria-label={piece.pinned ? tips.library.unpin(piece.title) : tips.library.pin(piece.title)}
        title={piece.pinned ? tips.library.unpinTitle : tips.library.pinTitle}
        onClick={onPin}
      >
        {piece.pinned ? '★' : '☆'}
      </button>
      <Link href={cardHref(piece)} className="piece-link">
        <h3>{piece.title}</h3>
        {piece.artist && <p className="muted">{piece.artist}</p>}
        {folder !== null && (
          <p className="piece-folder" data-testid="piece-folder">
            {strings.library.folder(folder)}
          </p>
        )}
        <div className="row piece-meta">
          {piece.music.length > 0 && (
            <span title={tips.library.versions} data-testid="piece-card-versions">
              {strings.library.versions(piece.music.length)}
            </span>
          )}
          {key && (
            <span title={tips.library.key} data-testid="piece-card-key">
              {strings.musicKeys.name(keyName(key.fifths, key.minor))}
            </span>
          )}
          {piece.scores.length > 0 && (
            <span title={tips.library.scores} data-testid="piece-card-scores">
              {strings.library.scores(piece.scores.length)}
            </span>
          )}
          {tracks > 0 && (
            <span title={tips.library.tracks} data-testid="piece-card-tracks">
              {strings.library.tracks(tracks)}
            </span>
          )}
          {piece.targetBpm !== null && (
            <span title={tips.library.target}>🎯 {piece.targetBpm}</span>
          )}
          {stars !== null && piece.source && (
            <span title={tips.source.cardStars(piece.source.name)} data-testid="piece-card-stars">
              ⭐ {formatStars(stars)}
            </span>
          )}
        </div>
        {practiceKnown && (
          <p className="piece-practice" data-testid="piece-practice">
            {stats.lastPractisedAt === null
              ? strings.library.notPractised
              : strings.library.practised(
                  ago(stats.lastPractisedAt, now),
                  formatMinutes(stats.practisedSec),
                )}
          </p>
        )}
        {context && (
          <p className="piece-when muted" data-testid="piece-when">
            {context}
          </p>
        )}
        {piece.tags.length > 0 && (
          <div className="row">
            {piece.tags.map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </div>
        )}
      </Link>
      {setlist && (
        <div className="row card-actions">
          {onMove && (
            <>
              <button
                type="button"
                className="btn small icon"
                aria-label={tips.library.moveUp}
                onClick={() => {
                  onMove(-1);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                className="btn small icon"
                aria-label={tips.library.moveDown}
                onClick={() => {
                  onMove(1);
                }}
              >
                ↓
              </button>
            </>
          )}
          <span className="spacer" />
          <button type="button" className="btn small ghost" onClick={onRemove}>
            {strings.library.removeFromSetlist}
          </button>
        </div>
      )}
    </li>
  );
}

function ContinueRow({ items, now }: { items: { piece: Piece; at: number }[]; now: number }) {
  if (items.length === 0) return null;
  return (
    <section className="library-continue" aria-label={tips.library.continue}>
      <h2>{strings.library.continue}</h2>
      <ul className="library-continue-list">
        {items.map(({ piece, at }) => (
          <li key={piece.id}>
            <Link
              href={`/piece/${piece.id}`}
              className="library-continue-item"
              data-testid="continue-item"
            >
              <strong>{piece.title}</strong>
              <span className="muted">{ago(at, now)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LibraryPage() {
  const pieces = useAsync(() => api.listPieces(), 'pieces');
  const setlists = useAsync(() => api.getSetlists(), 'setlists');
  const { inOrder, saveEdit, doHeldAgain } = useSetlistEdits(setlists);
  const membership = useSetlistMembership(setlists, inOrder);
  const sessions = useAsync(() => api.listSessions(), 'sessions');
  const [query, setQuery] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [setlistId, setSetlistId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [libraryChoice, setLibraryChoice] = useState<SortChoice>(savedLibrarySort);
  const [setlistChoice, setSetlistChoice] = useState<{ sort: SortKey; reversed: boolean }>({
    sort: 'setlist',
    reversed: false,
  });
  const [resume] = useState(readResume);
  const [now] = useState(() => Date.now());
  const searchRef = useRef<HTMLInputElement>(null);
  const [location, navigate] = useLocation();
  const folder = folderAt(location);

  const selectSetlist = (id: string | null) => {
    setSetlistId(id);
    setSetlistChoice({ sort: 'setlist', reversed: false });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const lists = setlists.data?.setlists ?? [];
  const active = lists.find((s) => s.id === setlistId) ?? null;
  const membershipText = membershipStatusText(membership.status);

  const index = useMemo(() => (pieces.data ? buildPieceIndex(pieces.data) : null), [pieces.data]);
  const tagList = useMemo(() => (pieces.data ? allTags(pieces.data) : []), [pieces.data]);
  const stats = useMemo(
    () =>
      buildStats(pieces.data ?? [], sessions.data ?? [], (pieceId) =>
        lastOpenedAt(resume, pieceId),
      ),
    [pieces.data, sessions.data, resume],
  );
  const choice = active ? setlistChoice : libraryChoice;
  const searching = query.trim() !== '';
  const filtered =
    pieces.data && index
      ? filterPieces(pieces.data, { query, tags, pieceIds: active ? active.pieceIds : null }, index)
      : [];
  const flat = active !== null || searching || tags.length > 0;
  const folders = flat ? [] : foldersAt(filtered, folder);
  const here = flat ? filtered : piecesAt(filtered, folder);
  const shown = searching ? here : sortPieces(here, choice, stats);
  const pickable = flat ? shown : filtered.filter((p) => isInside(p, folder));
  const atTop = !flat && folder === '';
  const folderName = folder.split('/').at(-1) ?? folder;
  const heading =
    active?.name ?? (flat || atTop ? strings.library.title : strings.library.folder(folderName));
  const continueItems = atTop ? recentlyOpened(pieces.data ?? [], stats, 4) : [];
  const sortOptions: readonly SortKey[] = active ? ['setlist', ...LIBRARY_SORTS] : LIBRARY_SORTS;

  const chooseSort = (next: { sort: SortKey; reversed: boolean }) => {
    console.info('dewidebug library sort chosen', { ...next, setlist: active?.id ?? null });
    if (active) {
      setSetlistChoice(next);
      return;
    }
    const parsed = LibrarySort.safeParse(next.sort);
    if (!parsed.success) return;
    const stored = { sort: parsed.data, reversed: next.reversed };
    setLibraryChoice(stored);
    rememberLibrarySort(stored);
  };

  const togglePin = (piece: Piece) => {
    const pinned = !piece.pinned;
    console.info('dewidebug library pin toggled', { id: piece.id, pinned });
    pieces.setData((list) => list?.map((p) => (p.id === piece.id ? { ...p, pinned } : p)));
    api.patchPiece(piece.id, { pinned }).then(
      (next) => {
        pieces.setData((list) => list?.map((p) => (p.id === next.id ? next : p)));
      },
      (e: unknown) => {
        console.warn('dewidebug library pin failed; reloading', { id: piece.id, error: String(e) });
        pieces.reload();
      },
    );
  };

  const pick = () => {
    const chosen = pickForMe(pickable, stats, now);
    console.info('dewidebug library pick for me', {
      from: pickable.length,
      folder,
      chosen: chosen?.id ?? null,
    });
    if (chosen) navigate(cardHref(chosen));
  };

  return (
    <div className="library">
      <aside className="setlists" aria-label={tips.library.setlists}>
        <h2>{strings.library.setlists}</h2>
        <button
          type="button"
          className={`setlist-btn${setlistId === null ? ' on' : ''}`}
          onClick={() => {
            selectSetlist(null);
            if (folder !== '') navigate('/');
          }}
        >
          {strings.library.allPieces}
        </button>
        {lists.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`setlist-btn${setlistId === s.id ? ' on' : ''}`}
            onClick={() => {
              selectSetlist(s.id);
            }}
          >
            {s.name} <span className="muted">({s.pieceIds.length})</span>
          </button>
        ))}
        <button
          type="button"
          className="btn small sun"
          data-testid="new-setlist"
          onClick={() => {
            const name = window.prompt(strings.library.setlistNamePrompt, units.newSetlistName);
            if (!name?.trim()) return;
            const id = newId();
            saveEdit({ kind: 'add', list: { id, name: name.trim(), pieceIds: [] } });
            selectSetlist(id);
          }}
        >
          {strings.library.newSetlist}
        </button>
        <HeldEdits ready={setlists.data !== undefined} onDoAgain={doHeldAgain} />
        {membershipText !== null && (
          <p
            role="status"
            data-testid="setlist-status"
            className={membership.status.kind === 'failed' ? 'error' : 'muted'}
          >
            {membershipText}
          </p>
        )}
        {active && (
          <div className="row">
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                const name = window.prompt(strings.library.renamePrompt, active.name);
                if (name?.trim()) saveEdit({ kind: 'rename', list: active, name: name.trim() });
              }}
            >
              {strings.library.rename}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                if (!window.confirm(strings.library.deleteConfirm(active.name))) return;
                saveEdit({ kind: 'delete', list: active });
                selectSetlist(null);
              }}
            >
              {strings.common.delete}
            </button>
          </div>
        )}
      </aside>

      <main className="library-main">
        <div className="row library-head">
          <h1>{heading}</h1>
          <span className="spacer" />
          <input
            ref={searchRef}
            className="input search"
            type="search"
            placeholder={tips.library.search}
            aria-label={tips.library.searchLabel}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setCreating(true);
            }}
            data-testid="new-piece"
          >
            {strings.library.newPiece}
          </button>
        </div>
        {!flat && folder !== '' && <FolderTrail folder={folder} />}
        {atTop && <TodaySection />}
        <ContinueRow items={continueItems} now={now} />
        <div className="row library-sort">
          <label className="row sort-field">
            <span>{strings.library.sort}</span>
            <select
              className="input"
              aria-label={tips.library.sortLabel}
              value={choice.sort}
              disabled={searching}
              onChange={(e) => {
                const sort = sortOptions.find((o) => o === e.target.value);
                if (sort) chooseSort({ sort, reversed: false });
              }}
            >
              {sortOptions.map((o) => (
                <option key={o} value={o}>
                  {strings.library.sorts[o]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn small ghost"
            aria-label={tips.library.reverse}
            aria-pressed={choice.reversed}
            disabled={searching}
            onClick={() => {
              chooseSort({ sort: choice.sort, reversed: !choice.reversed });
            }}
          >
            {choice.reversed ? strings.library.reversed : strings.library.reverse}
          </button>
          {searching && <span className="muted">{strings.library.bestMatch}</span>}
          <span className="spacer" />
          <button
            type="button"
            className="btn small sun"
            data-testid="pick-for-me"
            disabled={pickable.length === 0}
            title={tips.library.pickForMe}
            onClick={pick}
          >
            {strings.library.pickForMe}
          </button>
        </div>
        {tagList.length > 0 && (
          <div className="row tag-filter" aria-label={tips.library.tagFilter}>
            {tagList.map((t) => (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={tags.includes(t)}
                onClick={() => {
                  setTags((current) =>
                    current.includes(t) ? current.filter((x) => x !== t) : [...current, t],
                  );
                }}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {pieces.error && <p className="error">{units.message(pieces.error)}</p>}
        {pieces.loading && !pieces.data && <p className="muted">{strings.library.loading}</p>}
        {pieces.data?.length === 0 && (
          <div className="empty-state card">
            <h2>{strings.library.emptyTitle}</h2>
            <p>{strings.library.emptyHint}</p>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setCreating(true);
              }}
            >
              {strings.library.newPiece}
            </button>
          </div>
        )}
        {active?.pieceIds.length === 0 && <p className="muted">{strings.library.setlistEmpty}</p>}
        <FolderCards folders={folders} />
        <ul className="piece-grid">
          {shown.map((piece) => (
            <PieceCard
              key={piece.id}
              piece={piece}
              stats={stats.get(piece.id) ?? NO_STATS}
              sort={choice.sort}
              now={now}
              practiceKnown={sessions.data !== undefined}
              setlist={active}
              folder={flat ? (piece.folder ?? null) : null}
              onPin={() => {
                togglePin(piece);
              }}
              onMove={
                active && choice.sort === 'setlist' && !choice.reversed && !searching
                  ? (delta) => {
                      const { id, title } = piece;
                      saveEdit({ kind: 'move', list: active, piece: { id, title }, delta });
                    }
                  : null
              }
              onRemove={() => {
                if (active) membership.change(active.id, active.name, piece.id, false);
              }}
            />
          ))}
        </ul>
        {pieces.data && pieces.data.length > 0 && pickable.length === 0 && !active && (
          <p className="muted">{flat ? strings.library.noMatch : strings.library.folderEmpty}</p>
        )}
        <InstallApp />
      </main>
      <NewPieceDialog
        open={creating}
        folder={flat ? '' : folder}
        onClose={() => {
          setCreating(false);
        }}
      />
    </div>
  );
}
