import type { FileName, Piece, TransposeFile } from '@pcaa/shared';
import { fileIcons, strings, tips } from '../strings.ts';
import { KeySwitch } from './KeySwitch.tsx';
import { VersionCards } from './VersionCards.tsx';

function HowItWorks() {
  const { title, list, piano, score, stored } = strings.versions.how;
  return (
    <details className="version-how" data-testid="version-how">
      <summary>{title}</summary>
      <p>{list}</p>
      <p>{piano}</p>
      <p>{score}</p>
      <p>{stored}</p>
    </details>
  );
}

export function ChooseVersion({
  piece,
  lastOpened,
  onCarryOn,
  onTranspose,
  onOpen,
  onOpenScore,
  onSaved,
}: {
  piece: Piece;
  lastOpened: string | null;
  onCarryOn: () => void;
  onTranspose: (moves: TransposeFile[]) => void;
  onOpen: (file: FileName) => void;
  onOpenScore: (file: FileName) => void;
  onSaved: (next: Piece) => void;
}) {
  return (
    <section
      className="choose-version"
      aria-label={tips.versions.choose}
      data-testid="choose-version"
    >
      <h2>{strings.versions.choose}</h2>
      {lastOpened !== null && (
        <button
          type="button"
          className="btn primary carry-on"
          title={tips.versions.carryOn}
          data-testid="carry-on"
          onClick={onCarryOn}
        >
          {strings.versions.carryOn(lastOpened)}
        </button>
      )}
      <KeySwitch piece={piece} onTranspose={onTranspose} />
      <VersionCards piece={piece} openFile={null} onOpen={onOpen} onSaved={onSaved} />
      {piece.scores.length > 0 && (
        <ul className="file-list version-list">
          {piece.scores.map((score) => (
            <li key={score.file} className="version-card" data-testid="score-card">
              <p className="version-score-name">
                {fileIcons.scores} {score.name}
              </p>
              <div className="row version-actions">
                <button
                  type="button"
                  className="btn sun"
                  title={tips.versions.openScore}
                  data-testid="score-open"
                  onClick={() => {
                    onOpenScore(score.file);
                  }}
                >
                  {strings.versions.openScore}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <HowItWorks />
    </section>
  );
}
