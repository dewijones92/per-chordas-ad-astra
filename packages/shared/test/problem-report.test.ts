import { PROBLEM_REPORT } from '../../fixtures/src/problem.ts';
import { describe, expect, it } from 'vitest';
import {
  MAX_PROBLEM_EVENTS,
  ProblemReport,
  ProblemReportKey,
  type ProblemEvent,
} from '../src/problem-report.ts';
import { cutAtAWord, MAX_LINE_CHARS, withoutSecrets } from '../src/problem-text.ts';

const event = (message: string): ProblemEvent => ({ ...PROBLEM_REPORT.events[0], message });

describe('a problem report', () => {
  it('is read back as it was written', () => {
    expect(ProblemReport.parse(PROBLEM_REPORT)).toEqual(PROBLEM_REPORT);
  });

  it('is never of another kind or from another app', () => {
    for (const change of [{ kind: 'screen' }, { kind: 'crash' }, { app: 'totum' }])
      expect(ProblemReport.safeParse({ ...PROBLEM_REPORT, ...change }).success).toBe(false);
    expect(ProblemReport.safeParse({ ...PROBLEM_REPORT, appVersion: '1.2.3' }).success).toBe(false);
  });

  it('drops what it does not know, such as pictures or a person the browser claims to be', () => {
    const smuggled = { ...PROBLEM_REPORT, screenshots: [{ base64: 'AAAA' }], person: 'someone' };
    expect(ProblemReport.parse(smuggled)).toEqual(PROBLEM_REPORT);
  });

  it('holds only so many lines', () => {
    const events = Array.from({ length: MAX_PROBLEM_EVENTS + 1 }, () => event('one'));
    expect(ProblemReport.safeParse({ ...PROBLEM_REPORT, events }).success).toBe(false);
    expect(ProblemReport.safeParse({ ...PROBLEM_REPORT, events: events.slice(1) }).success).toBe(
      true,
    );
  });

  it('cleans and shortens each line when it is read, and a second time changes nothing', () => {
    const long = `asked by someone@example.com ${'word '.repeat(400)}`;
    const once = ProblemReport.parse({ ...PROBLEM_REPORT, events: [event(long)] });
    const [line] = once.events;
    expect(line?.message).toMatch(/^asked by \[email\] word/);
    expect(line?.message.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
    expect(ProblemReport.parse(once)).toEqual(once);
  });

  it('is known by a key that no Totum report can have', () => {
    expect(ProblemReportKey.safeParse('piano-20261229T100000Z-0f8fad5b').success).toBe(true);
    for (const wrong of [
      '20261229T100000Z',
      'piano-',
      'piano-a/../../b',
      `piano-${'a'.repeat(90)}`,
    ])
      expect(ProblemReportKey.safeParse(wrong).success).toBe(false);
  });
});

describe('taking secrets out of a line', () => {
  const random = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF3hI6kL9n';

  it.each([
    ['mail dewi.someone+x@mail.example.co.uk now', 'mail [email] now'],
    ['mail someone%40example.com now', 'mail [email] now'],
    ['got https://a.example/b?code=123&state=9 back', 'got https://a.example/b?[removed] back'],
    ['got https://a.example/b#access_token=123', 'got https://a.example/b?[removed]'],
    ['/api/sessions?pieceId=waltz 200', '/api/sessions?[removed] 200'],
    ['https://user:pass@a.example/b', 'https://a.example/b'],
    ['{"token":"abc","n":1}', '{"token: [removed]","n":1}'],
    ['Authorization: Basic abc def', 'Authorization: [removed]'],
    ['cookie=a=1; b=2', 'cookie: [removed]'],
    ['sent Bearer abcdefgh.ijkl', 'sent Bearer [removed]'],
    [`pass ya29.${random}`, 'pass [removed]'],
    [`pass ${['ghp', random.replaceAll('-', '')].join('_')}`, 'pass [removed]'],
    [`opaque ${random}`, 'opaque [removed]'],
  ])('%s', (given, wanted) => {
    expect(withoutSecrets(given)).toBe(wanted);
    expect(withoutSecrets(wanted)).toBe(wanted);
  });

  it.each([
    'dewidebug play-along play {"from":"0.00","speed":1,"state":"running","transpose":5}',
    'commit 0123456789abcdef0123456789abcdef01234567 is live',
    'file a-very-long-name-of-a-piece-in-c-major-for-two-hands-2.musicxml',
    'https://a.example/assets/index-Ab12.js:10:20',
    'is it ready? yes',
  ])('leaves alone: %s', (line) => {
    expect(withoutSecrets(line)).toBe(line);
  });

  it('never cuts a word in two, so half an address cannot slip through', () => {
    expect(cutAtAWord('one two three', 10)).toBe('one two…');
    expect(cutAtAWord('one two', 10)).toBe('one two');
    expect(cutAtAWord('x'.repeat(50), 10)).toBe('…');
  });
});
