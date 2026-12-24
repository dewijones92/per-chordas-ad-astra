import type { HardBit } from '@pcaa/shared';
import { beatsIn } from './loop-range.ts';
import type { PerfBar } from './performance.ts';

interface Place {
  from: number;
  to: number;
}

export interface MovedBit {
  bit: HardBit;
  to: Place;
}

export interface PlacedBits {
  bits: HardBit[];
  moved: MovedBit[];
  lost: HardBit[];
}

function isWhereSaved(bars: readonly PerfBar[], bit: HardBit): boolean {
  return bars[bit.from]?.number === bit.fromBar && bars[bit.to]?.number === bit.toBar;
}

function beatsFit(bit: HardBit, from: PerfBar, to: PerfBar): boolean {
  const first = bit.fromBeat ?? 0;
  const end = bit.toBeat ?? beatsIn(to);
  if (first >= beatsIn(from) || end > beatsIn(to)) return false;
  return from !== to || end > first;
}

function placesFor(bars: readonly PerfBar[], bit: HardBit): Place[] {
  const places: Place[] = [];
  bars.forEach((first, from) => {
    if (first.number !== bit.fromBar) return;
    bars.forEach((last, to) => {
      if (to < from || last.number !== bit.toBar) return;
      if (beatsFit(bit, first, last)) places.push({ from, to });
    });
  });
  return places;
}

function writtenBars(bars: readonly PerfBar[], place: Place): string {
  return bars
    .slice(place.from, place.to + 1)
    .map((b) => b.measure)
    .join(' ');
}

function certainPlace(bars: readonly PerfBar[], bit: HardBit): Place | null {
  const places = placesFor(bars, bit);
  const sameLength = places.filter((p) => p.to - p.from === bit.to - bit.from);
  const likely = sameLength.length > 0 ? sameLength : places;
  const [nearest] = likely.toSorted(
    (a, b) => Math.abs(a.from - bit.from) - Math.abs(b.from - bit.from),
  );
  if (!nearest) return null;
  const written = writtenBars(bars, nearest);
  return likely.every((p) => writtenBars(bars, p) === written) ? nearest : null;
}

export function placeHardBits(
  bars: readonly PerfBar[] | undefined,
  saved: readonly HardBit[],
): PlacedBits {
  const placed: PlacedBits = { bits: [], moved: [], lost: [] };
  for (const bit of saved) {
    if (!bars || isWhereSaved(bars, bit)) {
      placed.bits.push(bit);
      continue;
    }
    const to = certainPlace(bars, bit);
    if (!to) {
      placed.lost.push(bit);
      continue;
    }
    placed.bits.push({ ...bit, ...to });
    placed.moved.push({ bit, to });
  }
  return placed;
}

export function reportPlaces(
  file: string,
  bars: readonly PerfBar[] | undefined,
  { moved, lost }: PlacedBits,
): void {
  const pointsAt = (bit: HardBit) => [
    bars?.[bit.from]?.number ?? null,
    bars?.[bit.to]?.number ?? null,
  ];
  for (const { bit, to } of moved) {
    console.info('dewidebug hard bit points at other bars now; using the bars it names', {
      file,
      bit: bit.id,
      savedBars: [bit.fromBar, bit.toBar],
      savedPlace: [bit.from, bit.to],
      barsThereNow: pointsAt(bit),
      usedPlace: [to.from, to.to],
    });
  }
  for (const bit of lost) {
    console.warn('dewidebug hard bit points at other bars now; no certain place for it', {
      file,
      bit: bit.id,
      savedBars: [bit.fromBar, bit.toBar],
      savedPlace: [bit.from, bit.to],
      barsThereNow: pointsAt(bit),
    });
  }
}
