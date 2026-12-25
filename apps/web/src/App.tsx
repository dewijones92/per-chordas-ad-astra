import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Route, Router, Switch, useLocation, useRoute } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { IS_STATIC_MODE } from './api/client.ts';
import { LibraryPage } from './library/LibraryPage.tsx';
import { KeysHelp } from './ui/KeysHelp.tsx';
import { MetronomeProvider, useMetronome } from './metronome/MetronomeProvider.tsx';
import { PiecePage } from './piece/PiecePage.tsx';
import { LogPage } from './practice/LogPage.tsx';
import {
  SessionFloat,
  TimedSessionProvider,
  useSessionOpenNonce,
} from './practice/TimedSession.tsx';
import {
  flushResume,
  markResumedTo,
  pullResume,
  readResume,
  rememberPath,
  shouldResumeTo,
} from './resume/resume.ts';
import { staticStorage } from './storage/static-backend.ts';
import { BuildBadge } from './sync/BuildBadge.tsx';
import { SyncPill } from './sync/SyncPill.tsx';
import { DistractionFreeEndsOffPiece } from './ui/DistractionFree.tsx';
import { LanguageSwitch } from './ui/LanguageSwitch.tsx';
import { ToolsPage } from './ui/ToolsPage.tsx';
import './ui/shell.css';
import { currentLanguage, names, strings, subscribeLanguage, tips } from './strings.ts';

const DEFAULT_SPONSOR_URL = 'https://ko-fi.com/totum';
const configuredSponsorUrl: unknown = import.meta.env['VITE_SPONSOR_URL'];
const SPONSOR_URL =
  typeof configuredSponsorUrl === 'string' && configuredSponsorUrl !== ''
    ? configuredSponsorUrl
    : DEFAULT_SPONSOR_URL;

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const [active] = useRoute(href === '/' ? '/' : `${href}/*?`);
  return (
    <Link href={href} className={`nav-link${active ? ' on' : ''}`}>
      {children}
    </Link>
  );
}

function MiniMetronome() {
  const m = useMetronome();
  if (!m.running) return null;
  return (
    <button
      type="button"
      className="btn small coral mini-metro"
      onClick={m.toggle}
      title={tips.nav.stopMetronome}
    >
      <span className={`mini-beat${m.tick?.beat === 0 ? ' accent' : ''}`} key={m.played} />
      {strings.nav.metronomeRunning(m.tick?.bpm ?? m.settings.bpm)}
    </button>
  );
}

function PieceRoute({ id }: { id: string }) {
  const opened = useSessionOpenNonce();
  return <PiecePage key={`${id}:${String(opened)}`} id={id} />;
}

function useResumeReady(storageVersion: number): boolean {
  const [readyVersion, setReadyVersion] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void pullResume().finally(() => {
      if (!cancelled) setReadyVersion(storageVersion);
    });
    const onHide = () => {
      flushResume();
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onHide);
    };
  }, [storageVersion]);
  return readyVersion === storageVersion;
}

function ResumeTracker() {
  const [location, navigate] = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      const target = shouldResumeTo(location, readResume());
      console.info('dewidebug resume on open', { at: location, target });
      if (target) {
        markResumedTo(target);
        navigate(target, { replace: true });
        return;
      }
    }
    rememberPath(location);
  }, [location, navigate]);
  return null;
}

function AppShell({ storageVersion }: { storageVersion: number }) {
  const ready = useResumeReady(storageVersion);
  return (
    <MetronomeProvider key={storageVersion}>
      <TimedSessionProvider>
        <div className="shell">
          <header className={`topbar${IS_STATIC_MODE ? ' topbar-public' : ''}`}>
            <Link href="/" className="brand" aria-label={tips.nav.brand}>
              <svg viewBox="0 0 64 64" width="34" height="34" aria-hidden="true">
                <rect width="64" height="64" rx="14" fill="#6d3df2" />
                <path
                  d="M32 9l6.6 14.2 15.4 1.8-11.4 10.6 3.1 15.3L32 43.2l-13.7 7.7 3.1-15.3L10 25l15.4-1.8z"
                  fill="#ffc53d"
                  stroke="#1d1533"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="brand-words">
                <span>{names.app.first}</span> <em>{names.app.second}</em>
              </span>
            </Link>
            <LanguageSwitch />
            <div className="topbar-links">
              <nav className="nav">
                <NavLink href="/">{strings.nav.library}</NavLink>
                <NavLink href="/log">{strings.common.practiceLog}</NavLink>
                <NavLink href="/tools">{strings.nav.tools}</NavLink>
              </nav>
              <span className="spacer" />
              <a
                href={SPONSOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn small sun topbar-sponsor"
                data-testid="topbar-sponsor"
                title={tips.nav.support}
              >
                {strings.nav.support}
              </a>
              {IS_STATIC_MODE && (
                <a
                  href={`${import.meta.env.BASE_URL}privacy.html`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn small ghost topbar-privacy"
                  data-testid="topbar-privacy"
                  title={tips.nav.privacy}
                >
                  {strings.nav.privacy}
                </a>
              )}
            </div>
            <KeysHelp />
            <MiniMetronome />
            <SyncPill />
            <BuildBadge />
          </header>
          <main className="content" key={storageVersion}>
            {!ready && <p className="muted boot">{strings.nav.finding}</p>}
            {ready && <ResumeTracker />}
            {ready && (
              <Switch>
                <Route path="/">
                  <LibraryPage />
                </Route>
                <Route path="/piece/:id">{(params) => <PieceRoute id={params.id} />}</Route>
                <Route path="/log">
                  <LogPage />
                </Route>
                <Route path="/tools">
                  <ToolsPage />
                </Route>
                <Route>
                  <div className="piece-missing">
                    <h1>{strings.nav.lost}</h1>
                    <Link href="/">{strings.nav.backToLibrary}</Link>
                  </div>
                </Route>
              </Switch>
            )}
          </main>
          <SessionFloat />
          <DistractionFreeEndsOffPiece />
        </div>
      </TimedSessionProvider>
    </MetronomeProvider>
  );
}

export function App() {
  useSyncExternalStore(subscribeLanguage, currentLanguage);
  const staticSnap = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);
  const storageVersion = IS_STATIC_MODE ? staticSnap.version : 0;
  if (IS_STATIC_MODE) {
    return (
      <Router hook={useHashLocation}>
        <AppShell storageVersion={storageVersion} />
      </Router>
    );
  }
  return <AppShell storageVersion={0} />;
}
