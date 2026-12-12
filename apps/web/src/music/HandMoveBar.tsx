import { strings, tips } from '../strings.ts';
import type { HandAction, HandScope, PickedHands } from './hand-moves.ts';

export type HandSaveStatus =
  { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; why: string };

function statusText(status: HandSaveStatus): string {
  if (status.kind === 'saving') return strings.playAlong.handSaving;
  if (status.kind === 'saved') return strings.playAlong.handSaved;
  return strings.playAlong.handSaveFailed(status.why);
}

export function HandMoveBar({
  picked,
  status,
  ready,
  onMove,
}: {
  picked: PickedHands;
  status: HandSaveStatus | null;
  ready: boolean;
  onMove: (action: HandAction, scope: HandScope) => void;
}) {
  const pressTip = (tip: string) => (ready ? tip : tips.playAlong.handsNotLoaded);
  return (
    <div
      className="hand-bar"
      data-testid="hand-move-bar"
      role="group"
      aria-label={tips.playAlong.handBar}
    >
      <span data-testid="hand-current">{strings.playAlong.handNames[picked.side]}</span>
      <button
        type="button"
        className="btn small"
        data-testid="hand-other-note"
        disabled={!ready}
        title={pressTip(tips.playAlong.otherHand)}
        onClick={() => {
          onMove('other', 'note');
        }}
      >
        {strings.playAlong.otherHand}
      </button>
      {picked.chord.length > 1 && (
        <button
          type="button"
          className="btn small"
          data-testid="hand-other-chord"
          disabled={!ready}
          title={pressTip(tips.playAlong.otherHandChord)}
          onClick={() => {
            onMove('other', 'chord');
          }}
        >
          {strings.playAlong.otherHandChord}
        </button>
      )}
      {picked.overridden && (
        <button
          type="button"
          className="btn small"
          data-testid="hand-auto-note"
          disabled={!ready}
          title={pressTip(tips.playAlong.autoHand)}
          onClick={() => {
            onMove('auto', 'note');
          }}
        >
          {strings.playAlong.autoHand}
        </button>
      )}
      {picked.chord.length > 1 && picked.chordOverridden.length > 0 && (
        <button
          type="button"
          className="btn small"
          data-testid="hand-auto-chord"
          disabled={!ready}
          title={pressTip(tips.playAlong.autoHandChord)}
          onClick={() => {
            onMove('auto', 'chord');
          }}
        >
          {strings.playAlong.autoHandChord}
        </button>
      )}
      {status && (
        <span
          className="hand-bar-status"
          data-testid="hand-save-status"
          data-kind={status.kind}
          role="status"
        >
          {statusText(status)}
        </span>
      )}
    </div>
  );
}
