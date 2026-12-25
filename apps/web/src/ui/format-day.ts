import { dateLocales } from '../strings.ts';

const SHORT_DATE: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

export function shortDate(at: number | string): string {
  return new Date(at).toLocaleDateString(dateLocales(), SHORT_DATE);
}

export function shortDay(day: string): string {
  const match = DAY_TEXT.exec(day);
  if (!match) return day;
  return shortDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime());
}
