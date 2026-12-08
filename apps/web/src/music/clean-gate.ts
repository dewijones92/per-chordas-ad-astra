import { speedPercent, type CleanMiss } from '@pcaa/shared';
import { strings } from '../strings.ts';
import {
  isClean,
  passAccuracy,
  WHOLE_PASS_EPSILON,
  type PassCheck,
  type PassRecord,
} from './pass-record.ts';
import { nextPassSpeed, previousPassSpeed, type Loop, type Ramp } from './transport.ts';

export interface CleanSettings {
  accuracy: number;
  runs: number;
  miss: CleanMiss;
}

export type CleanVerdict = 'advance' | 'hold' | 'back';

export interface CleanProbe {
  provisional: (to: number) => PassRecord;
  targetsBetween: (from: number, to: number) => number;
}

export interface CleanDecision {
  verdict: CleanVerdict;
  clean: boolean;
  wholePass: boolean;
  accuracy: number;
  run: number;
  needs: number;
  from: number;
  to: number;
}

export interface SettledPass {
  clean: boolean;
  accuracy: number | null;
}

export function judgePass(loop: Loop, probe: CleanProbe, threshold: number): PassCheck {
  if (probe.targetsBetween(loop.start, loop.end) === 0)
    return { clean: false, whole: false, judged: 0, accuracy: 0, empty: true };
  const pass = probe.provisional(loop.end);
  const whole = Math.abs(pass.from - loop.start) < WHOLE_PASS_EPSILON;
  return {
    clean: whole && isClean(pass, threshold),
    whole,
    judged: pass.judgements.length,
    accuracy: passAccuracy(pass),
    empty: false,
  };
}

export function accuracyPercent(decision: Pick<CleanDecision, 'accuracy'>): number {
  return Math.round(decision.accuracy * 100);
}

export function verdictText(decision: CleanDecision, selfCheck = false): string {
  const percent = speedPercent(decision.to);
  if (decision.verdict === 'advance') return strings.playAlong.cleanYes(percent);
  if (decision.verdict === 'back')
    return selfCheck
      ? strings.playAlong.cleanBackMarked(percent)
      : strings.playAlong.cleanBack(accuracyPercent(decision), percent);
  if (decision.clean) return strings.playAlong.cleanRun(decision.run, decision.needs, percent);
  return selfCheck
    ? strings.playAlong.cleanNoMarked(percent)
    : strings.playAlong.cleanNo(accuracyPercent(decision), percent);
}

export class CleanGate {
  private run = 0;
  private floor: number | null = null;
  private pending: { clean: boolean; wholePass: boolean } | null = null;
  private settled: SettledPass | null = null;

  setFloor(speed: number): void {
    this.floor = speed;
    console.info('dewidebug clean gate floor', { floor: speed });
  }

  reset(why: string): void {
    if (this.run !== 0 || this.pending !== null || this.settled !== null)
      console.info('dewidebug clean gate run reset', { why, run: this.run });
    this.run = 0;
    this.pending = null;
    this.settled = null;
  }

  plan(
    speed: number,
    ramp: Ramp,
    loop: Loop,
    probe: CleanProbe,
    settings: CleanSettings,
  ): CleanDecision | null {
    const check = judgePass(loop, probe, settings.accuracy);
    if (check.empty) {
      console.info('dewidebug clean gate skipped: no notes of yours in the loop', { loop });
      return null;
    }
    const { whole: wholePass, accuracy, clean } = check;
    this.run = clean ? this.run + 1 : 0;
    const reached = clean && this.run >= settings.runs;
    const verdict: CleanVerdict = reached
      ? 'advance'
      : clean || !wholePass || settings.miss === 'hold'
        ? 'hold'
        : 'back';
    const run = this.run;
    if (reached) this.run = 0;
    const to =
      verdict === 'advance'
        ? nextPassSpeed(speed, ramp)
        : verdict === 'back'
          ? previousPassSpeed(speed, ramp, this.floor ?? speed)
          : speed;
    this.pending = { clean, wholePass };
    this.settled = null;
    console.info('dewidebug clean gate verdict', {
      accuracy,
      threshold: settings.accuracy,
      judged: check.judged,
      wholePass,
      run,
      needs: settings.runs,
      verdict,
      from: speed,
      to,
    });
    return {
      verdict,
      clean,
      wholePass,
      accuracy,
      run,
      needs: settings.runs,
      from: speed,
      to,
    };
  }

  settle(pass: PassRecord, settings: CleanSettings): void {
    if (pass.ended !== 'wrap') return;
    const decided = this.pending;
    this.pending = null;
    const clean = decided !== null && decided.wholePass && isClean(pass, settings.accuracy);
    this.settled = { clean, accuracy: passAccuracy(pass) };
    if (decided === null) {
      console.info('dewidebug clean gate settled without a decision', {
        accuracy: passAccuracy(pass),
      });
      return;
    }
    if (decided.clean && !clean) {
      this.run = 0;
      console.info('dewidebug clean gate run reset', {
        why: 'the settled pass was not clean',
        accuracy: passAccuracy(pass),
      });
    }
    console.info('dewidebug clean gate settled', {
      accuracy: passAccuracy(pass),
      clean,
      decidedClean: decided.clean,
    });
  }

  takeSettled(): SettledPass {
    const settled = this.settled ?? { clean: false, accuracy: null };
    this.settled = null;
    return settled;
  }
}
