import { MAX_BASED_ON } from '@pcaa/shared';
import { describe, expect, it } from 'vitest';
import { OwnVersions } from '../src/sync/own-versions.ts';

describe('the versions a tab knows to be its own', () => {
  it('starts from what was opened, and adds what was sent and not answered', () => {
    const own = new OwnVersions('opened');
    expect(own.basedOn()).toEqual(['opened']);
    own.sending('one');
    own.sending('two');
    expect(own.basedOn()).toEqual(['opened', 'one', 'two']);
  });

  it('starts from a save once it has landed, and still names later ones not answered', () => {
    const own = new OwnVersions('opened');
    const one = own.sending('one');
    const two = own.sending('two');
    own.landed(one, 'one');
    expect(own.basedOn()).toEqual(['one', 'two']);
    expect(own.isStored('one')).toBe(false);
    own.landed(two, 'two');
    expect(own.basedOn()).toEqual(['two']);
    expect(own.isStored('two')).toBe(true);
  });

  it('ignores an older answer that arrives after a newer one', () => {
    const own = new OwnVersions('opened');
    const one = own.sending('one');
    const two = own.sending('two');
    own.landed(two, 'two');
    own.landed(one, 'one');
    expect(own.basedOn()).toEqual(['two']);
  });

  it('recognises a later save of its own, and nobody else’s', () => {
    const own = new OwnVersions('opened');
    own.sending('one');
    own.sending('two');
    expect(own.recognises('theirs')).toBe(false);
    expect(own.recognises('two')).toBe(true);
    expect(own.basedOn()).toEqual(['two']);
  });

  it('starts afresh from the version that was settled on', () => {
    const own = new OwnVersions('opened');
    const one = own.sending('one');
    own.startFrom('theirs');
    own.landed(one, 'one');
    expect(own.basedOn()).toEqual(['theirs']);
  });

  it('does not take the settled version for stored when a save of its own had landed before', () => {
    const own = new OwnVersions('opened');
    own.sending('refused');
    own.startFrom('theirs');
    expect(own.isStored('theirs')).toBe(true);

    own.landed(own.sending('mine'), 'mine');
    own.startFrom('theirs again');
    expect(own.isStored('theirs again')).toBe(false);
    own.landed(own.sending('theirs again'), 'theirs again');
    expect(own.isStored('theirs again')).toBe(true);
  });

  it('does not take the settled version for stored when it sent nothing itself and opened another', () => {
    const other = new OwnVersions('opened');
    other.startFrom('theirs');
    expect(other.isStored('theirs')).toBe(false);

    const same = new OwnVersions('theirs');
    same.startFrom('theirs');
    expect(same.isStored('theirs')).toBe(true);
  });

  it('never names more versions than the store takes, and always the last confirmed one', () => {
    const own = new OwnVersions('opened');
    for (let i = 0; i < MAX_BASED_ON * 2; i += 1) own.sending(`v${String(i)}`);
    const names = own.basedOn();
    expect(names).toHaveLength(MAX_BASED_ON);
    expect(names[0]).toBe('opened');
    expect(names.at(-1)).toBe(`v${String(MAX_BASED_ON * 2 - 1)}`);
  });
});
