import { bitKey, type Bookmark, type Piece } from '@pcaa/shared';
import { useState } from 'react';
import { api } from '../api/client.ts';
import { TempoHistory } from '../practice/TempoHistory.tsx';
import { rememberBitTried } from '../resume/resume.ts';
import { strings, tips } from '../strings.ts';
import { isHardSpot, parseSpotTempo } from './hard-spots.ts';
import { ladderOwner } from './ladder.ts';
import { SpotLadder } from './SpotLadder.tsx';

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'invalid' }
  | { kind: 'notFaster'; best: number }
  | { kind: 'failed'; why: string };

const IDLE: Status = { kind: 'idle' };

function statusText(status: Status, name: string): string | null {
  switch (status.kind) {
    case 'idle':
      return null;
    case 'saving':
      return strings.piece.spotSaving(name);
    case 'saved':
      return strings.piece.spotSaved(name);
    case 'invalid':
      return strings.piece.tempoInvalid;
    case 'notFaster':
      return strings.piece.spotNotFaster(name, status.best);
    case 'failed':
      return strings.piece.spotFailed(name, status.why);
  }
}

export function SpotControls({
  piece,
  mark,
  tempo,
  onJump,
  onPiece,
}: {
  piece: Piece;
  mark: Bookmark;
  tempo: number;
  onJump: () => void;
  onPiece: (next: Piece) => void;
}) {
  const [status, setStatus] = useState<Status>(IDLE);
  const spot = isHardSpot(mark) ? mark : null;

  const save = (what: string, work: () => Promise<Piece>, after: () => void) => {
    console.info('dewidebug hard spot saving', { piece: piece.id, bookmark: mark.id, what });
    setStatus({ kind: 'saving' });
    work().then(
      (next) => {
        console.info('dewidebug hard spot saved', {
          piece: piece.id,
          bookmark: mark.id,
          what,
          target: next.bookmarks.find((b) => b.id === mark.id)?.targetBpm ?? null,
          best: next.bookmarks.find((b) => b.id === mark.id)?.bestBpm ?? null,
        });
        onPiece(next);
        after();
        setStatus({ kind: 'saved' });
      },
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        console.warn('dewidebug hard spot save failed', {
          piece: piece.id,
          bookmark: mark.id,
          what,
          why,
        });
        setStatus({ kind: 'failed', why });
      },
    );
  };

  const editTarget = () => {
    const text = window.prompt(
      strings.piece.spotTargetPrompt(mark.name),
      String(mark.targetBpm ?? piece.targetBpm ?? tempo),
    );
    if (text === null) return;
    const parsed = parseSpotTempo(text);
    if (parsed.kind === 'invalid') {
      console.info('dewidebug hard spot target not saved: not a tempo', { text });
      setStatus({ kind: 'invalid' });
      return;
    }
    if (parsed.kind === 'empty' && spot === null) {
      console.info('dewidebug hard spot target not saved: empty and it had none');
      return;
    }
    const targetBpm = parsed.kind === 'tempo' ? parsed.bpm : null;
    save(
      'target',
      () => api.putBookmarkTarget(piece.id, mark.id, targetBpm),
      () => undefined,
    );
  };

  const submitBest = (target: Bookmark, bpm: number, done: () => void) => {
    const best = target.bestBpm ?? 0;
    if (bpm <= best) {
      console.info('dewidebug hard spot best not saved: not faster than the best', {
        piece: piece.id,
        bookmark: mark.id,
        bpm,
        best,
      });
      setStatus({ kind: 'notFaster', best });
      return;
    }
    save(
      'best',
      () => api.putBookmarkBest(piece.id, mark.id, bpm),
      () => {
        rememberBitTried(piece.id, target.score, target.id);
        done();
      },
    );
  };

  const recordBest = (target: Bookmark) => {
    const text = window.prompt(strings.piece.spotBestPrompt(mark.name), String(tempo));
    if (text === null) return;
    const parsed = parseSpotTempo(text);
    if (parsed.kind !== 'tempo') {
      console.info('dewidebug hard spot best not saved: not a tempo', { text });
      if (parsed.kind === 'invalid') setStatus({ kind: 'invalid' });
      return;
    }
    submitBest(target, parsed.bpm, () => undefined);
  };

  const text = statusText(status, mark.name);
  return (
    <span className="spot-controls" data-testid={spot ? 'hard-spot' : 'plain-bookmark'}>
      <button
        type="button"
        className="btn small"
        data-testid={spot ? 'spot-chip' : 'bookmark-jump'}
        title={spot ? tips.piece.spotChip(spot.name, spot.bestBpm ?? 0, spot.targetBpm) : undefined}
        onClick={onJump}
      >
        {spot ? strings.piece.spotChip(spot.name, spot.bestBpm ?? 0, spot.targetBpm) : mark.name}
      </button>
      <button
        type="button"
        className="btn small ghost"
        data-testid="spot-target"
        title={tips.piece.spotTarget(mark.name)}
        disabled={status.kind === 'saving'}
        onClick={editTarget}
      >
        {spot ? strings.piece.targetTempo : strings.piece.spotTarget}
      </button>
      {spot && (
        <button
          type="button"
          className="btn small teal"
          data-testid="spot-record"
          title={tips.piece.spotRecord(mark.name)}
          disabled={status.kind === 'saving'}
          onClick={() => {
            recordBest(spot);
          }}
        >
          {strings.piece.spotRecord}
        </button>
      )}
      {spot && (
        <TempoHistory
          pieceId={piece.id}
          historyKey={bitKey(piece.id, spot.score, spot.id)}
          kind="spot"
          name={spot.name}
          target={spot.targetBpm}
        />
      )}
      {spot && (
        <SpotLadder
          spot={spot}
          owner={ladderOwner(piece.id, mark.id)}
          saving={status.kind === 'saving'}
          onRecord={(bpm, done) => {
            console.info('dewidebug hard spot ladder best asked for', {
              piece: piece.id,
              bookmark: mark.id,
              bpm,
            });
            submitBest(spot, bpm, done);
          }}
        />
      )}
      {text !== null && (
        <span
          className={status.kind === 'failed' || status.kind === 'invalid' ? 'error' : 'muted'}
          role="status"
          data-testid="spot-status"
        >
          {text}
        </span>
      )}
    </span>
  );
}
