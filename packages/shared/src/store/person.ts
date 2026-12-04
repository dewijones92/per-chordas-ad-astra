import { personFromEmail, type HardBit, type PersonKey } from '../schemas.ts';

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

export function hardBitsFor(person: Person, bits: readonly HardBit[]): HardBit[] {
  return bits.map(({ best, ...bit }) =>
    person.owner || person.key === null ? bit : { ...bit, bestSpeed: best?.[person.key] ?? 0 },
  );
}

export function bestFor(person: Person, bit: HardBit): number {
  return person.owner || person.key === null ? bit.bestSpeed : (bit.best?.[person.key] ?? 0);
}

export function withBest(person: Person, bit: HardBit, speed: number): HardBit {
  if (person.owner || person.key === null) return { ...bit, bestSpeed: speed };
  return { ...bit, best: { ...bit.best, [person.key]: speed } };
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
    const { best: _ignored, ...fields } = bit;
    return { ...fields, bestSpeed: old.bestSpeed, ...(old.best ? { best: old.best } : {}) };
  });
  const added = incoming
    .filter((b) => !have.has(b.id))
    .map(({ best: _ignored, ...bit }) => withBest(person, { ...bit, bestSpeed: 0 }, bit.bestSpeed));
  return [...updated, ...added];
}
