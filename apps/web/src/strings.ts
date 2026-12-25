import { formatStars, type Language, type SourceRating } from '@pcaa/shared';
import * as english from './strings/en.ts';
import type { Strings, Tips, Units, Wording } from './strings/shape.ts';
import * as mandarin from './strings/zh-hant-tw.ts';

export { fileIcons, names } from './strings/en.ts';

const WORDING: Record<Language, Wording> = { 'en-GB': english, 'zh-Hant-TW': mandarin };

export let strings: Strings = english.strings;
export let tips: Tips = english.tips;
export let units: Units = english.units;

let language: Language = 'en-GB';
const listeners = new Set<() => void>();

export const currentLanguage = (): Language => language;

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setLanguage(next: Language): void {
  document.documentElement.lang = next;
  if (next === language) return;
  console.info('dewidebug language', { from: language, to: next });
  language = next;
  const wording = WORDING[next];
  strings = wording.strings;
  tips = wording.tips;
  units = wording.units;
  for (const listener of listeners) listener();
}

export function dateLocales(): Intl.LocalesArgument {
  return language === 'en-GB' ? [] : language;
}

export function ratingLine(rating: SourceRating): string {
  const stars = rating.stars === null ? '' : formatStars(rating.stars);
  const ratings = rating.ratings === null ? '' : units.source.ratings(rating.ratings);
  const views = rating.views === null ? '' : units.source.views(rating.views);
  const rated = stars !== '' && ratings !== '' ? `${stars} (${ratings})` : stars || ratings;
  return [
    rated === '' ? '' : `⭐ ${rated}`,
    views === '' ? '' : rated === '' ? `👀 ${views}` : views,
    units.source.noted(units.source.day(rating.notedOn)),
  ]
    .filter((part) => part !== '')
    .join(' · ');
}
