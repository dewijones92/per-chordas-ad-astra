import { NotALibraryError } from '@pcaa/shared';
import { useRef, useState, useSyncExternalStore } from 'react';
import { IS_STATIC_MODE } from '../api/client.ts';
import { staticStorage } from '../storage/static-backend.ts';
import { names, strings, tips } from '../strings.ts';

type Outcome = { kind: 'done' | 'failed'; text: string } | null;

let lastImport: Outcome = null;

function reasonOf(error: unknown): string {
  if (error instanceof NotALibraryError) return tips.libraryZip.notALibrary(error.message);
  return error instanceof Error ? error.message : String(error);
}

function fileNameOf(res: Response): string {
  const match = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '');
  return match?.[1] ?? names.libraryFile;
}

function Result({ outcome }: { outcome: Outcome }) {
  if (outcome === null) return null;
  return (
    <p
      className={outcome.kind === 'failed' ? 'error' : 'small-print'}
      data-testid="library-zip-result"
      data-outcome={outcome.kind}
    >
      {outcome.text}
    </p>
  );
}

function DownloadLibrary() {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const download = async () => {
    setBusy(true);
    setOutcome(null);
    console.info('dewidebug library download asked');
    try {
      const res = await fetch('/api/library.zip', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
      const name = fileNameOf(res);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 60_000);
      console.info('dewidebug library downloaded', { name, bytes: blob.size });
      setOutcome({ kind: 'done', text: strings.libraryZip.downloaded(name) });
    } catch (error) {
      console.warn('dewidebug library download failed', { error: String(error) });
      setOutcome({ kind: 'failed', text: strings.libraryZip.downloadFailed(reasonOf(error)) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="row">
        <button
          type="button"
          className="btn"
          data-testid="library-download"
          title={tips.libraryZip.download}
          disabled={busy}
          onClick={() => {
            void download();
          }}
        >
          {busy ? strings.libraryZip.preparing : strings.libraryZip.download}
        </button>
      </div>
      <Result outcome={outcome} />
      <p className="muted small-print">{strings.libraryZip.downloadHint}</p>
    </>
  );
}

function ImportLibrary() {
  const snap = useSyncExternalStore(staticStorage.subscribe, staticStorage.getSnapshot);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(lastImport);
  const settle = (next: Outcome) => {
    lastImport = next;
    setOutcome(next);
  };
  const importZip = async (file: File) => {
    setBusy(true);
    setProgress(null);
    settle(null);
    console.info('dewidebug library import asked', { name: file.name, bytes: file.size });
    try {
      const report = await staticStorage.importLibrary(
        new Uint8Array(await file.arrayBuffer()),
        (done, total) => {
          setProgress({ done, total });
        },
      );
      settle({
        kind: 'done',
        text: strings.libraryZip.imported(report.copied, report.alreadyThere),
      });
    } catch (error) {
      console.warn('dewidebug library import failed', { error: String(error) });
      settle({ kind: 'failed', text: strings.libraryZip.importFailed(reasonOf(error)) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="row">
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          hidden
          data-testid="library-import-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void importZip(file);
          }}
        />
        <button
          type="button"
          className="btn"
          data-testid="library-import"
          title={tips.libraryZip.import}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {!busy
            ? strings.libraryZip.import
            : progress === null
              ? strings.libraryZip.importing
              : strings.libraryZip.importingProgress(progress.done, progress.total)}
        </button>
      </div>
      <Result outcome={outcome} />
      <p className="muted small-print">
        {snap.backend === 'drive'
          ? strings.libraryZip.importHintDrive
          : strings.libraryZip.importHintLocal}
      </p>
    </>
  );
}

export function LibraryCard() {
  return (
    <section className="card panel stack" data-testid="library-card">
      <h2>{strings.libraryZip.title}</h2>
      {IS_STATIC_MODE ? <ImportLibrary /> : <DownloadLibrary />}
    </section>
  );
}
