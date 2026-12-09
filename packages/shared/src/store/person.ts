import {
  personFromEmail,
  type Bookmark,
  type BookmarkMark,
  type ColdTry,
  type HandBests,
  type HardBit,
  type HardBitHand,
  type PersonKey,
  type Piece,
} from '../schemas.ts';

export interface Person {
  key: PersonKey | null;
  owner: boolean;
  stamp: PersonKey | undefined;
  owns: (who: PersonKey | undefined) => boolean;
}

export function personOf(email: string | undefined, ownerKey: string): Person {
  const key = personFromEmail(email);
  if (ownerKey === '') return { key, owner: true, stamp: undefined, owns: () => true };
  if (key === null || key === ownerKey) {
    return {
      key,
      owner: true,
      stamp: undefined,
      owns: (who) => who === undefined || who === ownerKey,
    };
  }
  return { key, owner: false, stamp: key, owns: (who) => who === key };
}

export const SOLE_USER: Person = personOf(undefined, '');

const SINGLE_HANDS = ['right', 'left'] as const;

export function hardBitsFor(person: Person, bits: readonly HardBit[]): HardBit[] {
  return bits.map(({ best, bestHandBy, coldBy, ...bit }) => {
    if (person.owner || person.key === null) return bit;
    const { bestHand: _owners, cold: _ownersCold, ...rest } = bit;
    const mine = bestHandBy?.[person.key];
    const myCold = coldBy?.[person.key];
    return {
      ...rest,
      bestSpeed: best?.[person.key] ?? 0,
      ...(mine ? { bestHand: mine } : {}),
      ...(myCold ? { cold: myCold } : {}),
    };
  });
}

export function coldFor(
  person: Person,
  bit: Pick<HardBit, 'cold' | 'coldBy'>,
): ColdTry | undefined {
  if (person.owner || person.key === null) return bit.cold;
  return bit.coldBy?.[person.key];
}

export function withCold(person: Person, bit: HardBit, cold: ColdTry): HardBit {
  if (person.owner || person.key === null) return { ...bit, cold };
  return { ...bit, coldBy: { ...bit.coldBy, [person.key]: cold } };
}

export type BestFacts = Pick<HardBit, 'bestSpeed' | 'best' | 'bestHand' | 'bestHandBy'>;

export function bestFor(person: Person, bit: BestFacts, hand: HardBitHand = 'both'): number {
  if (person.owner || person.key === null) {
    return hand === 'both' ? bit.bestSpeed : (bit.bestHand?.[hand] ?? 0);
  }
  return hand === 'both'
    ? (bit.best?.[person.key] ?? 0)
    : (bit.bestHandBy?.[person.key]?.[hand] ?? 0);
}

export function withBest(
  person: Person,
  bit: HardBit,
  speed: number,
  hand: HardBitHand = 'both',
): HardBit {
  if (person.owner || person.key === null) {
    return hand === 'both'
      ? { ...bit, bestSpeed: speed }
      : { ...bit, bestHand: { ...bit.bestHand, [hand]: speed } };
  }
  if (hand === 'both') return { ...bit, best: { ...bit.best, [person.key]: speed } };
  const mine: HandBests = { ...bit.bestHandBy?.[person.key], [hand]: speed };
  return { ...bit, bestHandBy: { ...bit.bestHandBy, [person.key]: mine } };
}

export function mergeHardBitsFrom(
  person: Person,
  incoming: readonly HardBit[],
  stored: readonly HardBit[],
): HardBit[] {
  const sent = new Map(incoming.map((b) => [b.id, b]));
  const have = new Set(stored.map((b) => b.id));
  const updated = stored.map((old) => {
    const bit = sent.get(old.id);
    if (!bit) return old;
    const {
      best: _ignored,
      bestHand: _hands,
      bestHandBy: _handsBy,
      cold: _cold,
      coldBy: _coldBy,
      ...fields
    } = bit;
    return {
      ...fields,
      bestSpeed: old.bestSpeed,
      ...(old.best ? { best: old.best } : {}),
      ...(old.bestHand ? { bestHand: old.bestHand } : {}),
      ...(old.bestHandBy ? { bestHandBy: old.bestHandBy } : {}),
      ...(old.cold ? { cold: old.cold } : {}),
      ...(old.coldBy ? { coldBy: old.coldBy } : {}),
    };
  });
  const added = incoming
    .filter((b) => !have.has(b.id))
    .map((fresh) => {
      const {
        best: _ignored,
        bestHand,
        bestHandBy: _handsBy,
        cold: _cold,
        coldBy: _coldBy,
        ...bit
      } = fresh;
      return SINGLE_HANDS.reduce(
        (filed, hand) => {
          const speed = bestHand?.[hand];
          return speed === undefined ? filed : withBest(person, filed, speed, hand);
        },
        withBest(person, { ...bit, bestSpeed: 0 }, bit.bestSpeed),
      );
    });
  return [...updated, ...added];
}

export type BookmarkBests = Pick<Bookmark, 'bestBpm' | 'best'>;

export function bookmarkBestFor(person: Person, mark: BookmarkBests): number {
  if (person.owner || person.key === null) return mark.bestBpm ?? 0;
  return mark.best?.[person.key] ?? 0;
}

export function withBookmarkBest(person: Person, mark: Bookmark, bpm: number): Bookmark {
  if (person.owner || person.key === null) return { ...mark, bestBpm: bpm };
  return { ...mark, best: { ...mark.best, [person.key]: bpm } };
}

export function bookmarksFor(person: Person, marks: readonly Bookmark[]): Bookmark[] {
  return marks.map(({ best, bestBpm, ...mark }) => {
    const mine = bookmarkBestFor(person, { best, bestBpm });
    return mine > 0 ? { ...mark, bestBpm: mine } : mark;
  });
}

export function pieceFor(person: Person, piece: Piece): Piece {
  return { ...piece, bookmarks: bookmarksFor(person, piece.bookmarks) };
}

export function keepBookmarkTempos(
  incoming: readonly BookmarkMark[],
  stored: readonly Bookmark[],
): Bookmark[] {
  const have = new Map(stored.map((mark) => [mark.id, mark]));
  return incoming.map((mark) => {
    const kept = have.get(mark.id);
    return {
      ...mark,
      ...(kept?.targetBpm === undefined ? {} : { targetBpm: kept.targetBpm }),
      ...(kept?.bestBpm === undefined ? {} : { bestBpm: kept.bestBpm }),
      ...(kept?.best === undefined ? {} : { best: kept.best }),
    };
  });
}
