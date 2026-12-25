import type * as english from './en.ts';

type Worded<T> = T extends string
  ? string
  : T extends (...args: infer Args) => string
    ? (...args: Args) => string
    : { readonly [Key in keyof T]: Worded<T[Key]> };

export type Strings = Worded<typeof english.strings>;
export type Tips = Worded<typeof english.tips>;
export type Units = Worded<typeof english.units>;

export interface Wording {
  strings: Strings;
  tips: Tips;
  units: Units;
}
