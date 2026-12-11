import type { Fingering, HardBits } from '@pcaa/shared';

export interface RemovalFacts {
  hardBits: number | null;
  fingering: boolean | null;
}

export interface RemovalReads {
  hardBits: () => Promise<HardBits>;
  fingering: () => Promise<Fingering>;
}

export const hardBitsOnMusic = (bits: HardBits, file: string): number =>
  bits.files[file]?.length ?? 0;

export const hasFingeringOn = (fingering: Fingering, file: string): boolean =>
  Object.keys(fingering.files[file] ?? {}).length > 0;

export type RemovalStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'removing' }
  | { kind: 'failed'; why: string };

export const REMOVAL_IDLE: RemovalStatus = { kind: 'idle' };

export interface RemovalSteps<T> {
  file: string;
  ask: () => Promise<string>;
  confirm: (question: string) => boolean;
  remove: () => Promise<T>;
  report: (status: RemovalStatus) => void;
}

export async function runRemoval<T>(steps: RemovalSteps<T>): Promise<T | null> {
  const { file, report } = steps;
  report({ kind: 'checking' });
  try {
    const question = await steps.ask();
    const accepted = steps.confirm(question);
    console.info('dewidebug remove file confirmed or cancelled', { file, accepted });
    if (!accepted) {
      report(REMOVAL_IDLE);
      return null;
    }
    report({ kind: 'removing' });
    const result = await steps.remove();
    console.info('dewidebug remove file done', { file });
    report(REMOVAL_IDLE);
    return result;
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.warn('dewidebug remove file failed', { file, why });
    report({ kind: 'failed', why });
    return null;
  }
}

export async function readRemovalFacts(reads: RemovalReads, file: string): Promise<RemovalFacts> {
  const [bits, fingers] = await Promise.allSettled([reads.hardBits(), reads.fingering()]);
  if (bits.status === 'rejected')
    console.warn('dewidebug remove music file could not read its hard bits', {
      file,
      error: String(bits.reason),
    });
  if (fingers.status === 'rejected')
    console.warn('dewidebug remove music file could not read its fingering', {
      file,
      error: String(fingers.reason),
    });
  const facts: RemovalFacts = {
    hardBits: bits.status === 'fulfilled' ? hardBitsOnMusic(bits.value, file) : null,
    fingering: fingers.status === 'fulfilled' ? hasFingeringOn(fingers.value, file) : null,
  };
  console.info('dewidebug remove music file facts', { file, ...facts });
  return facts;
}
