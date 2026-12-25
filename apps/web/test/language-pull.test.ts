import { emptyResume, type Language, type ResumeState } from '@pcaa/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function openApp() {
  vi.resetModules();
  const resume = await import('../src/resume/resume.ts');
  const words = await import('../src/strings.ts');
  resume.applySavedLanguage();
  return { resume, words };
}

const holding = (code: Language, at: number): ResumeState => ({
  ...emptyResume(),
  language: { code, at },
});

const reply = (state: ResumeState, person = 'first') =>
  new Response(JSON.stringify(state), { headers: { 'x-person': person } });

const answer = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  answer.mockReset();
  answer.mockImplementation(() => Promise.resolve(reply(emptyResume())));
  vi.stubGlobal('fetch', answer);
});

afterEach(() => {
  document.documentElement.lang = 'en-GB';
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the language kept for a person', () => {
  it('is on before the server is asked, from what this browser holds', async () => {
    const before = await openApp();
    expect(before.words.currentLanguage()).toBe('en-GB');
    before.resume.chooseLanguage('zh-Hant-TW');

    const after = await openApp();
    expect(after.words.currentLanguage()).toBe('zh-Hant-TW');
    expect(after.words.strings.nav.library).toContain('曲庫');
    expect(document.documentElement.lang).toBe('zh-Hant-TW');
    expect(answer).not.toHaveBeenCalled();
  });

  it('comes from another device when that choice is the newer one', async () => {
    const { resume, words } = await openApp();
    answer.mockImplementation(() => Promise.resolve(reply(holding('zh-Hant-TW', 5))));
    await resume.pullResume();
    expect(words.currentLanguage()).toBe('zh-Hant-TW');

    answer.mockImplementation(() => Promise.resolve(reply(holding('en-GB', 4))));
    await resume.pullResume();
    expect(words.currentLanguage()).toBe('zh-Hant-TW');
  });

  it('stays when the server cannot be reached', async () => {
    const { resume, words } = await openApp();
    resume.chooseLanguage('zh-Hant-TW');
    answer.mockImplementation(() => Promise.reject(new Error('offline')));
    await resume.pullResume();
    expect(words.currentLanguage()).toBe('zh-Hant-TW');
  });

  it.each([
    ['the same person', 'first'],
    ['another person', 'second'],
  ])('wins when chosen while the server is still answering for %s', async (_who, person) => {
    const { resume, words } = await openApp();
    await resume.pullResume();
    let finish: (res: Response) => void = () => undefined;
    answer.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pulling = resume.pullResume();
    resume.chooseLanguage('zh-Hant-TW');
    finish(reply(holding('en-GB', 5), person));
    await pulling;
    expect(words.currentLanguage()).toBe('zh-Hant-TW');
    expect(resume.savedLanguage()).toBe('zh-Hant-TW');
  });

  it('is not passed on when another person signs in on the same browser', async () => {
    const first = await openApp();
    answer.mockImplementation(() => Promise.resolve(reply(holding('zh-Hant-TW', 5))));
    await first.resume.pullResume();

    const second = await openApp();
    expect(second.words.currentLanguage()).toBe('zh-Hant-TW');
    answer.mockImplementation(() => Promise.resolve(reply(emptyResume(), 'second')));
    await second.resume.pullResume();
    expect(second.words.currentLanguage()).toBe('en-GB');
    expect(second.resume.readResume().language).toBeNull();
  });

  it('is sent to the server with the rest of the place', async () => {
    const { resume } = await openApp();
    resume.chooseLanguage('zh-Hant-TW');
    resume.flushResume();
    await vi.waitFor(() => {
      expect(answer.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true);
    });
    const put = answer.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1];
    expect(JSON.parse(put?.body as string)).toMatchObject({ language: { code: 'zh-Hant-TW' } });
  });
});
