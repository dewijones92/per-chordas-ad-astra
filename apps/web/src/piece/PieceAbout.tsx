import { strings, tips } from '../strings.ts';

export function PieceAbout({ about, small }: { about: string | undefined; small: boolean }) {
  if (about === undefined) {
    return small ? null : (
      <span className="btn small ghost icon piece-about-room" aria-hidden="true">
        💬
      </span>
    );
  }
  return (
    <details className="piece-about" data-testid="piece-about-shown">
      <summary
        className={small ? 'btn small ghost' : 'btn small ghost icon'}
        aria-label={tips.piece.about}
        title={tips.piece.about}
      >
        {small ? strings.piece.about : '💬'}
      </summary>
      <p className="piece-about-text card" data-testid="piece-about-text">
        {about}
      </p>
    </details>
  );
}
