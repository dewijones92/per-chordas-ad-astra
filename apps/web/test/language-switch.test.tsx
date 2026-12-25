import { emptyResume } from '@pcaa/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyName } from '../src/music/keys.ts';
import { bestHandParts } from '../src/music/hard-bit-best.ts';
import { formatMinutes } from '../src/practice/timer.ts';
import { readResume, savedLanguage } from '../src/resume/resume.ts';
import { strings as english } from '../src/strings/en.ts';
import { strings as mandarin } from '../src/strings/zh-hant-tw.ts';
import {
  currentLanguage,
  ratingLine,
  setLanguage,
  strings,
  subscribeLanguage,
  tips,
} from '../src/strings.ts';
import { describeSync } from '../src/sync/describe.ts';
import { TUNINGS } from '../src/tuner/notes.ts';
import { shortDay } from '../src/ui/format-day.ts';
import { LanguageSwitch } from '../src/ui/LanguageSwitch.tsx';
import { NoteValues } from '../src/ui/NoteValues.tsx';
import { said } from '../src/ui/said.ts';
import { keysHelp } from '../src/ui/shortcuts.ts';

const mounted = vi.fn();

function Notes() {
  const [presses, setPresses] = useState(0);
  useEffect(() => {
    mounted();
  }, []);
  return (
    <>
      <input data-testid="typed" defaultValue="" />
      <button
        type="button"
        data-testid="count"
        onClick={() => {
          setPresses((n) => n + 1);
        }}
      >
        {String(presses)}
      </button>
      <NoteValues value={1} onChange={() => undefined} label={tips.metronome.quarter} />
    </>
  );
}

function Page() {
  useSyncExternalStore(subscribeLanguage, currentLanguage);
  return (
    <>
      <LanguageSwitch />
      <h1>{strings.nav.library}</h1>
      <Notes />
    </>
  );
}

const pressed = (testId: string) => screen.getByTestId(testId).getAttribute('aria-pressed');

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(emptyResume())))),
  );
  localStorage.clear();
  mounted.mockClear();
  setLanguage('en-GB');
});

afterEach(() => {
  setLanguage('en-GB');
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the language switch', () => {
  it('starts in English, says which language is on, and names each language in itself', () => {
    render(<Page />);
    expect(screen.getByRole('group', { name: tips.language.group })).toBeInTheDocument();
    expect(pressed('language-en')).toBe('true');
    expect(pressed('language-zh')).toBe('false');
    expect(screen.getByText('English')).toHaveAttribute('lang', 'en-GB');
    expect(screen.getByText('中文')).toHaveAttribute('lang', 'zh-Hant-TW');
    expect(savedLanguage()).toBe('en-GB');
  });

  it('turns the page to Mandarin and back, and remembers it', () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId('language-zh'));
    expect(pressed('language-zh')).toBe('true');
    expect(pressed('language-en')).toBe('false');
    expect(screen.getByRole('heading')).toHaveTextContent(mandarin.nav.library);
    expect(document.documentElement.lang).toBe('zh-Hant-TW');
    expect(readResume().language?.code).toBe('zh-Hant-TW');

    fireEvent.click(screen.getByTestId('language-en'));
    expect(screen.getByRole('heading')).toHaveTextContent(english.nav.library);
    expect(document.documentElement.lang).toBe('en-GB');
    expect(readResume().language?.code).toBe('en-GB');
  });

  it('keeps what is typed and what is running: nothing is mounted again', () => {
    render(<Page />);
    const typed = screen.getByTestId<HTMLInputElement>('typed');
    fireEvent.change(typed, { target: { value: 'slow, left hand' } });
    fireEvent.click(screen.getByTestId('count'));
    fireEvent.click(screen.getByTestId('language-zh'));
    expect(screen.getByTestId('typed')).toBe(typed);
    expect(typed.value).toBe('slow, left hand');
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it('does not record a press on the language already chosen twice', () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId('language-zh'));
    const at = readResume().language?.at;
    fireEvent.click(screen.getByTestId('language-zh'));
    expect(readResume().language?.at).toBe(at);
  });

  it('changes labels that come from a table', () => {
    render(<Page />);
    expect(screen.getAllByTitle(tips.metronome.triplet)).toHaveLength(1);
    fireEvent.click(screen.getByTestId('language-zh'));
    expect(tips.metronome.triplet).toContain('三連音');
    expect(screen.getAllByTitle(tips.metronome.triplet)).toHaveLength(1);
  });
});

describe('text made outside a component', () => {
  it('follows the language each time it is asked for', () => {
    const notice = said(() => strings.nav.library);
    expect(notice.text).toBe(english.nav.library);
    expect(keysHelp()[0]).toBe(english.keys.playPause);
    expect(keyName(-3, true)).toBe('C minor');

    setLanguage('zh-Hant-TW');
    expect(notice.text).toBe(mandarin.nav.library);
    expect(keysHelp()[0]).toBe(mandarin.keys.playPause);
    expect(keyName(-3, true)).toBe('C 小調');
    expect(keyName(0, false)).toBe('C 大調');
    expect(keyName(-2, false)).toBe('降 B 大調');
    expect(keyName(3, true)).toBe('升 F 小調');
    expect(formatMinutes(90 * 60)).toBe('1 小時 30 分鐘');
    const bit = { bestSpeed: 0.6, bestHand: { right: 0.9 } };
    expect(bestHandParts(bit)).toEqual(['右手 90%', '雙手 60%']);
    expect(TUNINGS.map((t) => strings.tuner.tunings[t.id])).toContain('🎸 DADGAD');
  });

  it('writes days, ratings and big numbers the Taiwanese way', () => {
    const rating = { stars: 4.8, ratings: 120, views: 15_000, notedOn: '2026-11-04' };
    expect(ratingLine(rating)).toBe('⭐ 4.8 (120 ratings) · 15k views · noted 4 Nov 2026');
    setLanguage('zh-Hant-TW');
    expect(ratingLine(rating)).toBe(
      '⭐ 4.8 (120 個評分) · 1.5 萬次瀏覽 · 記錄於 2026 年 11 月 4 日',
    );
    expect(shortDay('2026-12-09')).toMatch(/12.*9.*三/);
  });

  it('says in Mandarin why a save failed, also when it failed before the switch', () => {
    const local = {
      inFlight: 0,
      lastError: 'Could not save loops: Forbidden',
      lastSettledAt: 0,
      authExpired: false,
      placeError: null,
    };
    expect(describeSync(local, null, true).detail).toBe(local.lastError);
    setLanguage('zh-Hant-TW');
    expect(describeSync(local, null, true)).toMatchObject({
      text: mandarin.sync.notSaved,
      detail: '循環沒有儲存成功：沒有權限',
    });
  });
});
