import { NOT_SUPPORTED, type ProblemDevice } from '@pcaa/shared';
import { currentLanguage } from '../strings.ts';
import { layoutNow } from '../ui/layout.ts';
import { numberIn, rounded } from './numbers.ts';

interface Battery {
  level: number;
  charging: boolean;
}

interface Hints {
  getBattery?: () => Promise<Battery>;
  connection?: { saveData?: boolean };
  brave?: unknown;
  userAgentData?: { getHighEntropyValues?: (names: string[]) => Promise<{ model?: string }> };
}

const matches = (query: string): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

export class DeviceFacts {
  private held: ProblemDevice;

  constructor(nav: Navigator = navigator) {
    const hints: Hints = nav as Hints;
    this.held = {
      userAgent: nav.userAgent,
      brave: hints.brave !== undefined,
      model: NOT_SUPPORTED,
      layout: layoutNow(),
      installed: matches('(display-mode: standalone)'),
      language: currentLanguage(),
      screen: { width: window.innerWidth, height: window.innerHeight },
      pixelRatio: rounded(window.devicePixelRatio, 3),
      cores: numberIn(nav, 'hardwareConcurrency'),
      memoryGb: numberIn(nav, 'deviceMemory'),
      battery: NOT_SUPPORTED,
      savesData: hints.connection?.saveData ?? NOT_SUPPORTED,
      wantsLessMotion: matches('(prefers-reduced-motion: reduce)'),
    };
    this.ask(
      () => hints.getBattery?.(),
      ({ level, charging }) => ({
        battery: { level: rounded(level, 2), charging },
      }),
    );
    this.ask(
      () => hints.userAgentData?.getHighEntropyValues?.(['model']),
      ({ model }) => (model ? { model: model.slice(0, 80) } : {}),
    );
  }

  now(): ProblemDevice {
    return this.held;
  }

  private ask<T>(
    question: () => Promise<T> | undefined,
    learned: (answer: T) => Partial<ProblemDevice>,
  ): void {
    const asked = async () => {
      const answer = await question();
      if (answer !== undefined) this.held = { ...this.held, ...learned(answer) };
    };
    asked().catch((error: unknown) => {
      console.info('dewidebug problem recording could not ask the phone about itself', {
        error: String(error),
      });
    });
  }
}

export function deviceLine({ layout, model, cores, userAgent }: ProblemDevice): string {
  const named = model === NOT_SUPPORTED ? '' : `${model}, `;
  return `${named}${layout}, ${String(cores)} cores, ${userAgent}`;
}
