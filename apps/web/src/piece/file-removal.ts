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
