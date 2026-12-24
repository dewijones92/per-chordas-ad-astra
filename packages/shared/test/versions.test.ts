import { describe, expect, it } from 'vitest';
import { PiecePatch, Setlists, SetlistsSave } from '../src/schemas.ts';
import { changedElsewhere, MAX_BASED_ON, Version, versionOf } from '../src/versions.ts';

describe('the version of a value', () => {
  it('is the same for the same content, whatever order its keys were written in', () => {
    expect(versionOf({ a: 1, b: { c: 2, d: [3] } })).toBe(versionOf({ b: { d: [3], c: 2 }, a: 1 }));
    expect(versionOf('slowly')).toBe(versionOf('slowly'));
  });

  it('differs for different content, including order in a list and nothing at all', () => {
    const values = ['', ' ', 'a', 'b', 'ab', 'ba', null, 0, 80, '80', [], ['a', 'b'], ['b', 'a']];
    expect(new Set(values.map(versionOf)).size).toBe(values.length);
  });

  it('is well formed even for the longest notes', () => {
    for (const value of [null, '', '🎹'.repeat(10_000), { setlists: [] }])
      expect(Version.safeParse(versionOf(value)).success).toBe(true);
  });
});

describe('whether a save started from an older version', () => {
  it('is no when the stored value is one the save started from', () => {
    expect(changedElsewhere('old', 'new', [versionOf('old')])).toBe(false);
    expect(changedElsewhere('sent', 'new', [versionOf('old'), versionOf('sent')])).toBe(false);
  });

  it('is no when the store already holds what is being saved, such as a retry that had landed', () => {
    expect(changedElsewhere('new', 'new', [versionOf('old')])).toBe(false);
  });

  it('is no for a save that names no version, such as one from an old tab', () => {
    expect(changedElsewhere('theirs', 'mine', undefined)).toBe(false);
  });

  it('is yes when the stored value is none of those', () => {
    expect(changedElsewhere('theirs', 'mine', [versionOf('old')])).toBe(true);
  });
});

describe('the shapes of a save that names its versions', () => {
  const version = versionOf('old');

  it('takes a patch and setlists with versions and without them', () => {
    expect(PiecePatch.parse({ notes: 'new', basedOn: { notes: [version] } }).basedOn).toEqual({
      notes: [version],
    });
    expect(PiecePatch.parse({ notes: 'new' })).toEqual({ notes: 'new' });
    expect(SetlistsSave.parse({ setlists: [], basedOn: [version] }).basedOn).toEqual([version]);
    expect(SetlistsSave.parse({ setlists: [] })).toEqual({ setlists: [] });
  });

  it('refuses junk, an empty list, too many, and a field that has no version', () => {
    const many = Array.from({ length: MAX_BASED_ON + 1 }, () => version);
    for (const notes of [['junk'], [], many])
      expect(PiecePatch.safeParse({ notes: 'new', basedOn: { notes } }).success).toBe(false);
    expect(PiecePatch.safeParse({ basedOn: { title: [version] } }).success).toBe(false);
  });

  it('never leaves a version in the stored setlists', () => {
    expect(Setlists.parse({ setlists: [], basedOn: [version] })).toEqual({ setlists: [] });
  });
});
