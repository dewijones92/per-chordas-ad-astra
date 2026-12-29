import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Route, Router, Switch, useLocation, useRoute } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { IS_STATIC_MODE } from './api/client.ts';
import { FOLDER_ROUTE, isLibrary } from './library/folder-route.ts';
import { LibraryPage } from './library/LibraryPage.tsx';
import { KeysHelp } from './ui/KeysHelp.tsx';
import { MetronomeProvider } from './metronome/MetronomeProvider.tsx';
import { MiniMetronome } from './metronome/MiniMetronome.tsx';
import { VERSIONS_ROUTE } from './piece/piece-href.ts';
import { PiecePage } from './piece/PiecePage.tsx';
import { ProblemFloat } from './problem/ProblemFloat.tsx';
import { NewVersion } from './pwa/NewVersion.tsx';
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
  const [location] = useLocation();
  const [under] = useRoute(`${href}/*?`);
  const active = href === '/' ? isLibrary(location) : under;
  return (
    <Link href={href} className={`nav-link${active ? ' on' : ''}`}>
      {children}
    </Link>
  );
}

function PieceRoute({ id, versions = false }: { id: string; versions?: boolean }) {
  const opened = useSessionOpenNonce();
  return <PiecePage key={`${id}:${String(opened)}`} id={id} versions={versions} />;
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
    rememberPath(isLibrary(location) ? '/' : location);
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
              <img src={`${import.meta.env.BASE_URL}favicon.svg`} width="34" height="34" alt="" />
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
                <Route path={FOLDER_ROUTE}>
                  <LibraryPage />
                </Route>
                <Route path="/piece/:id">{(params) => <PieceRoute id={params.id} />}</Route>
                <Route path={VERSIONS_ROUTE}>
                  {(params) => <PieceRoute id={params.id} versions />}
                </Route>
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
          <NewVersion />
          {!IS_STATIC_MODE && <ProblemFloat />}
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
