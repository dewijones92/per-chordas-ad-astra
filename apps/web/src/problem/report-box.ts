import type { ProblemReportsState } from '@pcaa/shared';

const REMEMBERED_KEY = 'pcaa.report-box.v1';

function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBERED_KEY) === 'on';
  } catch {
    return false;
  }
}

function remember(on: boolean): void {
  try {
    if (on) localStorage.setItem(REMEMBERED_KEY, 'on');
    else localStorage.removeItem(REMEMBERED_KEY);
  } catch (error) {
    console.info('dewidebug report box could not be remembered', { error: String(error) });
  }
}

export class ReportBox {
  private on: boolean | null = null;
  private answered = false;
  private readonly watchers = new Set<() => void>();

  constructor(private readonly question: () => Promise<ProblemReportsState>) {}

  readonly isOn = (): boolean => (this.on ??= remembered());

  readonly watch = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  };

  async ask(): Promise<void> {
    if (this.answered) return;
    try {
      const { on } = await this.question();
      this.answered = true;
      this.on = on;
      remember(on);
      console.info('dewidebug report box', { on });
    } catch (error) {
      console.info('dewidebug report box did not answer; asking again later', {
        error: String(error),
      });
    }
    for (const watcher of this.watchers) watcher();
  }
}
