import { staticStorage } from '../storage/static-backend.ts';
import { strings, tips } from '../strings.ts';
import { changedElsewhereStore, useUnsettled } from '../sync/changed-elsewhere.ts';
import { activeBackend } from '../sync/use-drive-first.ts';
import './changed-elsewhere.css';

export function KeptDrafts({ pieceId }: { pieceId: string }) {
  const kept = useUnsettled().filter((u) => u.pieceId === pieceId);
  if (kept.length === 0) return null;
  const words = strings.changedElsewhere;
  const isInBrowser = activeBackend() === 'drive' && kept.some((u) => u.backend === 'local');
  return (
    <div className="changed-elsewhere" role="alert" data-testid="changed-elsewhere-kept">
      <p className="changed-elsewhere-what">{words.kept}</p>
      {isInBrowser && (
        <div className="changed-elsewhere-earlier">
          <p>{words.keptInBrowser}</p>
          <button
            type="button"
            className="btn small"
            title={tips.storage.disconnectDrive}
            data-testid="changed-elsewhere-to-browser"
            onClick={() => {
              staticStorage.disconnectDrive();
            }}
          >
            {strings.storage.disconnectDrive}
          </button>
        </div>
      )}
      {kept.map(({ field, mine, earlier }) => (
        <div key={field} className="changed-elsewhere-earlier" data-field={field}>
          <p className="changed-elsewhere-label">{words.keptWhat[field]}</p>
          {[...new Set([mine, ...earlier])].map((typed) => (
            <p
              key={typed}
              className="changed-elsewhere-theirs"
              data-testid="changed-elsewhere-kept-text"
            >
              {typed === '' ? words.nothing : typed}
            </p>
          ))}
          <button
            type="button"
            className="btn small ghost"
            title={tips.changedElsewhere.throwAway}
            data-testid="changed-elsewhere-throw-away"
            onClick={() => {
              console.info('dewidebug changed elsewhere: kept text thrown away on request', {
                piece: pieceId,
                field,
              });
              changedElsewhereStore.drop(pieceId, field);
            }}
          >
            {words.throwAway}
          </button>
        </div>
      ))}
    </div>
  );
}
