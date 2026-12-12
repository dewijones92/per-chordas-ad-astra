import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api/client.ts';
import { SESSION_MINUTES_MAX, SESSION_MINUTES_MIN } from '@pcaa/shared';
import { liveNotes } from '../practice/next-time.ts';
import { useTimedSession } from '../practice/TimedSession.tsx';
import { roundsFor, type SessionItem } from '../practice/timed-session.ts';
import {
  readResume,
  rememberSessionMinutes,
  rememberSessionRounds,
  rememberTodayDone,
  savedNextTime,
  savedSessionMinutes,
  savedSessionRounds,
  stampTimes,
} from '../resume/resume.ts';
import { CountInput } from '../ui/CountInput.tsx';
import { useAsync } from '../ui/use-async.ts';
import { describeSuggestion, itemName, rankToday, sessionLabel, suggestionHref } from './today.ts';
import { strings, tips } from '../strings.ts';

const CLOCK_REFRESH_MS = 60_000;

export function TodaySection() {
  const facts = useAsync(() => api.getToday(), 'today');
  const session = useTimedSession();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, CLOCK_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const [minutes, setMinutes] = useState(savedSessionMinutes);
  const [twice, setTwice] = useState(savedSessionRounds);
  const [done, setDone] = useState(() => stampTimes(readResume().todayDone));
  const tried = useMemo(() => stampTimes(readResume().bitsTried), []);
  const notes = useMemo(() => liveNotes(savedNextTime()), []);
  const items = useMemo(
    () => (facts.data ? rankToday(facts.data, tried, done, now) : []),
    [facts.data, tried, done, now],
  );

  useEffect(() => {
    if (!facts.data) return;
    console.info('dewidebug practise today ranked', {
      pieces: facts.data.pieces.length,
      tried: tried.size,
      doneMarks: done.size,
      warmUps: items.filter((s) => s.warmUp).length,
      notes: notes.size,
      suggested: items.map((s) => ({
        key: s.key,
        warmUp: s.warmUp,
        note: notes.has(s.key),
        score: Math.round(s.score * 10) / 10,
      })),
    });
  }, [facts.data, tried, done, items, notes]);

  const sessionItems = useMemo<SessionItem[]>(
    () => items.map((s) => ({ key: s.key, name: sessionLabel(s), href: suggestionHref(s) })),
    [items],
  );

  if (items.length === 0) return null;
  return (
    <section className="today" aria-label={tips.library.today.list} data-testid="today">
      <h2>{strings.library.today.title}</h2>
      <div className="today-session row">
        <button
          type="button"
          className="btn small teal"
          title={tips.session.start}
          data-testid="session-start"
          disabled={session.state !== null && session.state.phase !== 'summary'}
          onClick={() => {
            console.info('dewidebug practise today session start pressed', {
              items: sessionItems.length,
              minutes,
              twoRounds: twice,
            });
            session.start(sessionItems, minutes, roundsFor(twice));
          }}
        >
          {strings.session.start}
        </button>
        <label className="row small-field">
          {strings.session.minutesLabel}
          <CountInput
            value={minutes}
            min={SESSION_MINUTES_MIN}
            max={SESSION_MINUTES_MAX}
            label={tips.session.minutes}
            testId="session-minutes"
            onChange={(value) => {
              setMinutes(value);
              rememberSessionMinutes(value);
            }}
          />
        </label>
        <label className="row small-field" title={tips.session.rounds}>
          <input
            type="checkbox"
            checked={twice}
            data-testid="session-rounds"
            onChange={(e) => {
              console.info('dewidebug practise today two rounds switched', {
                on: e.target.checked,
              });
              setTwice(e.target.checked);
              rememberSessionRounds(e.target.checked);
            }}
          />
          {strings.session.twoRounds}
        </label>
      </div>
      <ul className="today-list">
        {items.map((s) => (
          <li key={s.key} className="today-item" data-testid="today-item">
            {s.warmUp && (
              <span
                className="today-warmup"
                data-testid="today-warmup"
                title={tips.library.today.warmUp}
              >
                {strings.library.today.warmUpMarker}
              </span>
            )}
            <Link href={suggestionHref(s)} className="today-link">
              {describeSuggestion(s, now)}
            </Link>
            <button
              type="button"
              className="btn small ghost"
              title={tips.library.today.doneFor(itemName(s))}
              data-testid="today-done"
              onClick={() => {
                console.info('dewidebug practise today marked done', { key: s.key });
                rememberTodayDone(s.key);
                const at = Date.now();
                setNow(at);
                setDone((current) => new Map(current).set(s.key, at));
              }}
            >
              {strings.library.today.done}
            </button>
            {notes.has(s.key) && (
              <p className="today-note" data-testid="today-note">
                {strings.library.today.note(notes.get(s.key)?.text ?? '')}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
