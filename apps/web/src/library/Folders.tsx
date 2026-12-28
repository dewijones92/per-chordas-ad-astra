import { folderTrail, type FolderHere } from '@pcaa/shared';
import { Link } from 'wouter';
import { strings, tips } from '../strings.ts';
import { folderHref } from './folder-route.ts';

export function FolderTrail({ folder }: { folder: string }) {
  const steps = folderTrail(folder);
  return (
    <nav className="folder-trail" aria-label={tips.library.folderTrail} data-testid="folder-trail">
      <ol>
        <li>
          <Link href="/">{strings.library.allFolders}</Link>
        </li>
        {steps.map(({ path, name }) => (
          <li key={path}>
            {path === folder ? (
              <span aria-current="page">{name}</span>
            ) : (
              <Link href={folderHref(path)}>{name}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function FolderCards({ folders }: { folders: readonly FolderHere[] }) {
  if (folders.length === 0) return null;
  return (
    <ul className="piece-grid" aria-label={tips.library.folders}>
      {folders.map(({ path, name, pieces }) => (
        <li key={path}>
          <Link href={folderHref(path)} className="folder-card" data-testid="folder-card">
            <h3>{strings.library.folder(name)}</h3>
            <p>{strings.library.folderPieces(pieces)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
