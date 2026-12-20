import { strings, tips } from '../strings.ts';
import { BUILD_DATE, BUILD_FULL_SHA, BUILD_SHORT_SHA, hashChips } from './build-info.ts';
import './sync.css';

export function BuildBadge() {
  if (BUILD_FULL_SHA === '') {
    return (
      <span className="build-badge build-badge-dev" data-testid="build-badge">
        {strings.build.dev}
      </span>
    );
  }
  const label = tips.build.version(BUILD_FULL_SHA, BUILD_DATE);
  return (
    <span
      className="build-badge"
      data-testid="build-badge"
      role="img"
      aria-label={label}
      title={label}
    >
      {hashChips(BUILD_SHORT_SHA).map((chip, index) => (
        <span
          key={`${chip.char}-${String(index)}`}
          className="build-chip"
          style={{ backgroundColor: chip.bg, color: chip.fg }}
        >
          {chip.char}
        </span>
      ))}
    </span>
  );
}
