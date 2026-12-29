import { MetronomePanel } from '../metronome/MetronomePanel.tsx';
import { useSpaceForMetronome } from '../metronome/MetronomeProvider.tsx';
import { TunerPanel } from '../tuner/TunerPanel.tsx';
import '../piece/piece.css';
import { RecordProblem } from '../problem/RecordProblem.tsx';
import { InstallApp } from '../pwa/InstallApp.tsx';
import { strings } from '../strings.ts';
import { LibraryCard } from './LibraryCard.tsx';

export function ToolsPage() {
  useSpaceForMetronome();
  return (
    <div className="tools-page">
      <h1>{strings.tools.title}</h1>
      <section className="card panel stack">
        <h2>{strings.common.metronome}</h2>
        <MetronomePanel />
        <p className="muted">{strings.tools.metronomeHint}</p>
      </section>
      <section className="card panel stack">
        <h2>{strings.tools.tuner}</h2>
        <TunerPanel />
      </section>
      <LibraryCard />
      <InstallApp hint />
      <RecordProblem />
    </div>
  );
}
