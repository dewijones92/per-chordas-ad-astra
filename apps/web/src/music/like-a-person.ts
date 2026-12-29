import type { PerformanceFile, PlayStyle } from '@pcaa/shared';
import { humanTouch } from './human-touch.ts';
import { matchPerformance } from './match-performance.ts';
import type { ScoreModel } from './model.ts';
import type { Performance } from './performance.ts';
import type { ExactSound } from './sound-desk.ts';
import { hasOwnLoudness } from './voicing.ts';

export type PlayedBy =
  | { by: 'performance'; matched: number; notes: number }
  | { by: 'app'; swell: boolean; pedal: boolean }
  | { by: 'file' }
  | { by: 'no-piano' }
  | { by: 'plain' };

export interface Interpretation {
  perf: Performance;
  played: PlayedBy;
  sound: ExactSound | null;
}

const LEAST_MATCHED_SHARE = 0.5;

export function interpret(
  score: ScoreModel,
  perf: Performance,
  file: PerformanceFile | null,
  style: PlayStyle,
): Interpretation {
  if (style === 'written') return { perf, played: { by: 'plain' }, sound: null };
  if (file) {
    const { notes, matched, sound } = matchPerformance(perf, file);
    const isThisMusic = matched >= perf.notes.length * LEAST_MATCHED_SHARE;
    console.info('dewidebug performance matched to the score', {
      matched,
      notes: perf.notes.length,
      pressed: file.notes.length,
      used: isThisMusic,
    });
    if (isThisMusic)
      return {
        perf: { ...perf, notes },
        played: { by: 'performance', matched, notes: notes.length },
        sound,
      };
  }
  const touched = humanTouch(score, perf);
  if (touched) {
    console.info('dewidebug human touch worked out', { touches: touched.touches });
    return {
      perf: { ...perf, notes: touched.notes },
      played: {
        by: 'app',
        swell: touched.touches.some((t) => t.swell),
        pedal: touched.touches.some((t) => t.pedal),
      },
      sound: null,
    };
  }
  const isWritten = hasOwnLoudness(
    score,
    score.staves.map((s) => s.index),
  );
  return { perf, played: { by: isWritten ? 'file' : 'no-piano' }, sound: null };
}
