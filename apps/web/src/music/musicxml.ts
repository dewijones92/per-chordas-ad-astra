import { beatTicks } from '../metronome/click.ts';
import { fingerKind, isGuitarName } from './file-check.ts';
import {
  firstPerTick,
  GRACE_TICKS,
  roleFor,
  staffName,
  TPQ,
  uniqueStaffNames,
  velocityForPercent,
  type DynamicMark,
  type Jump,
  type KeyMark,
  type PedalMark,
  type PedalMove,
  type Roll,
  type ScoreMeasure,
  type ScoreModel,
  type ScoreNote,
  type Finger,
  type Fretted,
  type ScorePart,
  type ScoreStaff,
  type TempoMark,
  type Volta,
} from './model.ts';
import { child, childElements, childNumber, childrenNamed, childText, text } from './xml.ts';

export const STEP_SEMITONES: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const HALF_PEDAL_PERCENT = 50;

interface MeasureFacts {
  nominal: number;
  beat: number;
  extent: number;
  implicit: boolean;
  numberAttr: string;
  startRepeat: boolean;
  endRepeat: number;
  markers: string[];
  jump: { kind: 'dacapo' | 'dalsegno'; segno: string } | null;
  endings: { numbers: number[]; start: boolean; stop: boolean } | null;
}

function fingerOf(note: Element, guitarPart: boolean): { finger?: Finger } {
  const technical = childrenNamed(note, 'notations').flatMap((n) => childrenNamed(n, 'technical'));
  for (const t of technical) {
    for (const [tag, style] of [
      ['fingering', ''],
      ['pluck', 'rhGuitarFingering'],
      ['string', 'stringNumber'],
    ] as const) {
      const text = childText(t, tag);
      const kind = text ? fingerKind(text, style, guitarPart) : null;
      if (kind) return { finger: { text: text.trim(), kind } };
    }
  }
  return {};
}

function frettedOf(note: Element): { fretted?: Fretted } {
  for (const t of childrenNamed(note, 'notations').flatMap((n) => childrenNamed(n, 'technical'))) {
    const string = childNumber(t, 'string');
    const fret = childNumber(t, 'fret');
    if (string !== null && fret !== null) return { fretted: { string, fret } };
  }
  return {};
}

function rollOf(note: Element): { roll?: Roll } {
  const sign = childrenNamed(note, 'notations')
    .map((n) => child(n, 'arpeggiate'))
    .find((a) => a !== null);
  if (!sign) return {};
  return { roll: sign.getAttribute('direction') === 'down' ? 'down' : 'up' };
}

function dynamicsOf(note: Element): number | null {
  const percent = Number(note.getAttribute('dynamics') ?? Number.NaN);
  return Number.isFinite(percent) && percent >= 0 ? percent : null;
}

const PEDAL_MOVES: Readonly<Record<string, PedalMove>> = {
  start: 'change',
  resume: 'down',
  change: 'change',
  stop: 'up',
  discontinue: 'up',
};

function pedalSigns(direction: Element): PedalMove[] {
  return childrenNamed(direction, 'direction-type')
    .flatMap((type) => childrenNamed(type, 'pedal'))
    .flatMap((pedal) => PEDAL_MOVES[pedal.getAttribute('type') ?? ''] ?? []);
}

function damperMove(sound: Element): PedalMove | null {
  const damper = sound.getAttribute('damper-pedal');
  if (damper === null) return null;
  if (damper === 'yes') return 'down';
  return Number(damper) >= HALF_PEDAL_PERCENT ? 'down' : 'up';
}

function tuningOf(attributes: Element): number[] {
  for (const details of childrenNamed(attributes, 'staff-details')) {
    const strings = childrenNamed(details, 'staff-tuning')
      .map((t) => ({
        line: Number(t.getAttribute('line')),
        pitch:
          12 * ((childNumber(t, 'tuning-octave') ?? 0) + 1) +
          (STEP_SEMITONES[childText(t, 'tuning-step').toUpperCase()] ?? 0) +
          (childNumber(t, 'tuning-alter') ?? 0),
      }))
      .sort((a, b) => a.line - b.line);
    if (strings.length > 0) return strings.map((s) => s.pitch);
  }
  return [];
}

interface PendingNote {
  source: Element;
  staff: number;
  measure: number;
  rel: number;
  ticks: number;
  pitch: number;
  tieForward: boolean;
  grace: boolean;
  finger?: Finger;
  fretted?: Fretted;
  velocity?: number;
  roll?: Roll;
}

interface Pending<T> {
  measure: number;
  rel: number;
  value: T;
}

function parseEndingNumbers(raw: string): number[] {
  return raw
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
}

function emptyFacts(): MeasureFacts {
  return {
    nominal: 0,
    beat: TPQ,
    extent: 0,
    implicit: false,
    numberAttr: '',
    startRepeat: false,
    endRepeat: 0,
    markers: [],
    jump: null,
    endings: null,
  };
}

function wordsJump(words: string): { kind: 'dacapo' | 'dalsegno' } | 'fine' | 'tocoda' | null {
  const w = words.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^d\.?\s?c\.?(\s|$)|da capo/.test(w)) return { kind: 'dacapo' };
  if (/^d\.?\s?s\.?(\s|$)|dal segno/.test(w)) return { kind: 'dalsegno' };
  if (w === 'fine') return 'fine';
  if (w.startsWith('to coda')) return 'tocoda';
  return null;
}

export function parseMusicXml(doc: Document, sources?: Map<ScoreNote, Element>): ScoreModel {
  const root = doc.documentElement;
  if (root.tagName !== 'score-partwise') throw new Error('Not a partwise MusicXML file');
  const version = root.getAttribute('version') ?? '';
  const warnings: string[] = [];
  const work = child(root, 'work');
  const title =
    (work ? childText(work, 'work-title') : '') || childText(root, 'movement-title') || '';
  const identification = child(root, 'identification');
  const composer =
    (identification ? childrenNamed(identification, 'creator') : [])
      .find((c) => c.getAttribute('type') === 'composer')
      ?.textContent.trim() ?? '';

  const names = new Map<string, string>();
  const instruments = new Map<string, string>();
  const partList = child(root, 'part-list');
  if (partList) {
    for (const sp of childrenNamed(partList, 'score-part')) {
      const sound = childrenNamed(sp, 'score-instrument')
        .map((si) => childText(si, 'instrument-sound') || childText(si, 'instrument-name'))
        .find((x) => x !== '');
      if (sound) instruments.set(sp.getAttribute('id') ?? '', sound);
      names.set(
        sp.getAttribute('id') ?? '',
        childText(sp, 'part-name') || childText(sp, 'part-abbreviation'),
      );
    }
  }

  const partEls = childrenNamed(root, 'part');
  if (partEls.length === 0) throw new Error('This MusicXML file has no parts');
  const parts: ScorePart[] = [];
  const staves: ScoreStaff[] = [];
  const facts: MeasureFacts[] = [];
  const pendingNotes: PendingNote[] = [];
  const pendingTempos: Pending<number>[] = [];
  const pendingDynamics: Pending<{ part: number; velocity: number }>[] = [];
  const pendingPedals: Pending<{ part: number; move: PedalMove }>[] = [];
  const pendingKeys: Pending<{ fifths: number; minor: boolean }>[] = [];
  const seen = { pitched: false };

  partEls.forEach((partEl, partIndex) => {
    const id = partEl.getAttribute('id') ?? '';
    const measuresEl = childrenNamed(partEl, 'measure');
    let staffCount = 1;
    for (const m of measuresEl) {
      for (const a of childrenNamed(m, 'attributes')) {
        staffCount = Math.max(staffCount, childNumber(a, 'staves') ?? 1);
      }
    }
    const listed = names.get(id) ?? '';
    const name = listed !== '' ? listed : `Part ${String(partIndex + 1)}`;
    const base = staves.length;
    const instrument = instruments.get(id) ?? '';
    const guitarPart = isGuitarName(instrument || name);
    const part: ScorePart = { name, staves: [], instrument };
    for (let s = 0; s < staffCount; s++) {
      const role = roleFor(staffCount, s);
      staves.push({
        index: base + s,
        part: partIndex,
        role,
        name: staffName(name, staffCount, s),
      });
      part.staves.push(base + s);
    }
    parts.push(part);

    let divisions = 1;
    let nominal = 4 * TPQ;
    let beat = TPQ;
    let transpose = 0;
    let pendingGrace: PendingNote[] = [];

    measuresEl.forEach((mEl, mIndex) => {
      const f = (facts[mIndex] ??= emptyFacts());
      if (partIndex === 0) {
        f.implicit = mEl.getAttribute('implicit') === 'yes';
        f.numberAttr = mEl.getAttribute('number') ?? '';
      }
      let cursor = 0;
      let extent = 0;
      let lastStart = 0;
      const toTicks = (d: number) => (d / divisions) * TPQ;

      const movePedal = (move: PedalMove, offset: number) => {
        pendingPedals.push({
          measure: mIndex,
          rel: cursor + offset,
          value: { part: partIndex, move },
        });
      };

      const readSound = (sound: Element, offset = 0, pedalWritten = false) => {
        const tempo = Number(sound.getAttribute('tempo'));
        if (Number.isFinite(tempo) && tempo > 0) {
          pendingTempos.push({ measure: mIndex, rel: cursor + offset, value: tempo });
        }
        const dyn = Number(sound.getAttribute('dynamics'));
        if (sound.hasAttribute('dynamics') && Number.isFinite(dyn)) {
          pendingDynamics.push({
            measure: mIndex,
            rel: cursor,
            value: { part: partIndex, velocity: velocityForPercent(dyn) },
          });
        }
        const damper = pedalWritten ? null : damperMove(sound);
        if (damper !== null) movePedal(damper, offset);
        if (partIndex !== 0) return;
        const segno = sound.getAttribute('segno');
        if (segno !== null) f.markers.push(`segno:${segno}`);
        const coda = sound.getAttribute('coda');
        if (coda !== null) f.markers.push(`coda:${coda}`);
        const tocoda = sound.getAttribute('tocoda');
        if (tocoda !== null) f.markers.push(`tocoda:${tocoda}`);
        if (sound.getAttribute('fine') !== null) f.markers.push('fine');
        if (sound.getAttribute('dacapo') === 'yes') f.jump = { kind: 'dacapo', segno: '' };
        const dalsegno = sound.getAttribute('dalsegno');
        if (dalsegno !== null) f.jump = { kind: 'dalsegno', segno: dalsegno };
      };

      for (const el of childElements(mEl)) {
        switch (el.tagName) {
          case 'attributes': {
            divisions = childNumber(el, 'divisions') ?? divisions;
            const time = child(el, 'time');
            if (time) {
              const beats = childText(time, 'beats')
                .split('+')
                .reduce((sum, b) => sum + (Number(b) || 0), 0);
              const beatType = childNumber(time, 'beat-type') ?? 4;
              if (beats > 0) {
                nominal = (beats * 4 * TPQ) / beatType;
                beat = beatTicks(beats, beatType, TPQ);
              }
            }
            const key = child(el, 'key');
            const fifths = key ? childNumber(key, 'fifths') : null;
            if (fifths !== null && partIndex === 0) {
              pendingKeys.push({
                measure: mIndex,
                rel: cursor,
                value: {
                  fifths,
                  minor: key !== null && childText(key, 'mode').toLowerCase() === 'minor',
                },
              });
            }
            if (!part.tuning) {
              const tuning = tuningOf(el);
              if (tuning.length > 0) part.tuning = tuning;
            }
            const tr = child(el, 'transpose');
            if (tr) {
              transpose =
                (childNumber(tr, 'chromatic') ?? 0) + 12 * (childNumber(tr, 'octave-change') ?? 0);
            }
            break;
          }
          case 'note': {
            const isChord = child(el, 'chord') !== null;
            const grace = child(el, 'grace') !== null;
            const ticks = toTicks(childNumber(el, 'duration') ?? 0);
            const start = isChord ? lastStart : cursor;
            const pitchEl = child(el, 'pitch');
            const staffNo = Math.min(staffCount, Math.max(1, childNumber(el, 'staff') ?? 1));
            const tieForward = childrenNamed(el, 'tie').some(
              (t) => t.getAttribute('type') === 'start',
            );
            const percent = dynamicsOf(el);
            if (pitchEl && child(el, 'cue') === null && percent !== 0) {
              seen.pitched = true;
              const step = STEP_SEMITONES[childText(pitchEl, 'step').toUpperCase()] ?? 0;
              const octave = childNumber(pitchEl, 'octave') ?? 4;
              const alter = Math.round(childNumber(pitchEl, 'alter') ?? 0);
              const note: PendingNote = {
                source: el,
                staff: base + staffNo - 1,
                measure: mIndex,
                rel: start,
                ticks,
                pitch: 12 * (octave + 1) + step + alter + transpose,
                tieForward,
                grace,
                ...fingerOf(el, guitarPart),
                ...frettedOf(el),
                ...(percent === null ? {} : { velocity: velocityForPercent(percent) }),
                ...rollOf(el),
              };
              if (grace) pendingGrace.push(note);
              else {
                const graces = pendingGrace.filter((g) => g.staff === note.staff);
                pendingGrace = pendingGrace.filter((g) => g.staff !== note.staff);
                graces.forEach((g, gi) => {
                  pendingNotes.push({
                    ...g,
                    measure: mIndex,
                    rel: start - (graces.length - gi) * GRACE_TICKS,
                    ticks: GRACE_TICKS,
                  });
                });
                pendingNotes.push(note);
              }
            }
            if (!grace && !isChord) {
              lastStart = cursor;
              cursor += ticks;
            }
            extent = Math.max(extent, cursor);
            break;
          }
          case 'backup':
            cursor -= toTicks(childNumber(el, 'duration') ?? 0);
            break;
          case 'forward':
            cursor += toTicks(childNumber(el, 'duration') ?? 0);
            extent = Math.max(extent, cursor);
            break;
          case 'sound':
            readSound(el);
            break;
          case 'direction': {
            const sounds = childrenNamed(el, 'sound');
            const offset = toTicks(childNumber(el, 'offset') ?? 0);
            const signs = pedalSigns(el);
            for (const move of signs) movePedal(move, offset);
            for (const sound of sounds) readSound(sound, offset, signs.length > 0);
            if (partIndex === 0 && sounds.length === 0) {
              for (const w of Array.from(el.getElementsByTagName('words'))) {
                const meaning = wordsJump(text(w));
                if (meaning === 'fine') f.markers.push('fine');
                else if (meaning === 'tocoda') f.markers.push('tocoda:');
                else if (meaning) f.jump ??= { kind: meaning.kind, segno: '' };
              }
              if (el.getElementsByTagName('segno').length > 0) f.markers.push('segno:');
              if (el.getElementsByTagName('coda').length > 0) f.markers.push('coda:');
            }
            break;
          }
          case 'barline': {
            if (partIndex !== 0) break;
            const repeat = child(el, 'repeat');
            if (repeat?.getAttribute('direction') === 'forward') f.startRepeat = true;
            if (repeat?.getAttribute('direction') === 'backward') {
              f.endRepeat = Math.max(2, Number(repeat.getAttribute('times')) || 2);
            }
            const ending = child(el, 'ending');
            if (ending) {
              const type = ending.getAttribute('type') ?? '';
              const numbers = parseEndingNumbers(ending.getAttribute('number') ?? '');
              f.endings ??= { numbers, start: false, stop: false };
              if (type === 'start') {
                f.endings.start = true;
                f.endings.numbers = numbers;
              } else f.endings.stop = true;
            }
            for (const s of childrenNamed(el, 'sound')) readSound(s);
            break;
          }
          default:
            break;
        }
      }
      f.nominal = Math.max(f.nominal, nominal);
      if (partIndex === 0) f.beat = beat;
      f.extent = Math.max(f.extent, extent);
    });
  });

  if (!seen.pitched) warnings.push('No pitched notes found');

  const measures: ScoreMeasure[] = [];
  let tick = 0;
  let number = 0;
  facts.forEach((f, index) => {
    const ticks = f.implicit && f.extent > 0 ? f.extent : Math.max(f.nominal, f.extent);
    if (!f.implicit) number += 1;
    const written = /^\d+$/.test(f.numberAttr) ? Number(f.numberAttr) : 0;
    if (written >= 1) number = written;
    measures.push({
      index,
      number: Math.max(1, number),
      tick,
      ticks,
      startRepeat: f.startRepeat,
      endRepeat: f.endRepeat,
      markers: [...new Set(f.markers)],
      jump: null,
      sectionEnd: false,
      beat: f.beat,
    });
    tick += ticks;
  });

  const allMarkers = measures.flatMap((m) => m.markers);
  const toCoda = allMarkers.find((m) => m.startsWith('tocoda:'));
  const codaFor = (to: string) => {
    const name = to.slice('tocoda:'.length);
    return (
      allMarkers.find((m) => m === `coda:${name}`) ??
      allMarkers.find((m) => m.startsWith('coda:')) ??
      ''
    );
  };
  facts.forEach((f, index) => {
    if (!f.jump) return;
    const measure = measures[index];
    if (!measure) return;
    const segno =
      f.jump.kind === 'dacapo'
        ? 'start'
        : (allMarkers.find((m) => m === `segno:${f.jump?.segno ?? ''}`) ??
          allMarkers.find((m) => m.startsWith('segno:')) ??
          'start');
    const after = measures.slice(index + 1).flatMap((m) => m.markers);
    const usesCoda = toCoda !== undefined && after.some((m) => m.startsWith('coda:'));
    const jump: Jump = {
      jumpTo: segno,
      playUntil: usesCoda ? toCoda : allMarkers.includes('fine') ? 'fine' : 'end',
      continueAt: usesCoda ? codaFor(toCoda) : '',
      playRepeats: false,
    };
    measure.jump = jump;
  });

  const voltas: Volta[] = [];
  let open: { start: number; endings: number[] } | null = null;
  facts.forEach((f, index) => {
    if (f.endings?.start) open = { start: index, endings: f.endings.numbers };
    if (f.endings?.stop && open) {
      voltas.push({ start: open.start, end: index + 1, endings: open.endings });
      open = null;
    }
  });
  const unclosed = open as { start: number; endings: number[] } | null;
  if (unclosed)
    voltas.push({ start: unclosed.start, end: unclosed.start + 1, endings: unclosed.endings });

  const at = (p: { measure: number; rel: number }) => (measures[p.measure]?.tick ?? 0) + p.rel;
  const notes: ScoreNote[] = pendingNotes.map((n) => ({
    staff: n.staff,
    measure: n.measure,
    pitch: n.pitch,
    tick: at(n),
    ticks: n.ticks,
    tieForward: n.tieForward,
    grace: n.grace,
    ...(n.finger ? { finger: n.finger } : {}),
    ...(n.fretted ? { fretted: n.fretted } : {}),
    ...(n.velocity === undefined ? {} : { velocity: n.velocity }),
    ...(n.roll ? { roll: n.roll } : {}),
  }));
  if (sources) {
    for (const [i, pending] of pendingNotes.entries()) {
      const note = notes[i];
      if (note) sources.set(note, pending.source);
    }
  }
  const tempos: TempoMark[] = pendingTempos.map((t) => ({ tick: at(t), bpm: t.value }));
  const dynamics: DynamicMark[] = pendingDynamics.map((d) => ({ tick: at(d), ...d.value }));
  const pedals: PedalMark[] = pendingPedals.map((p) => ({
    tick: at(p),
    measure: p.measure,
    ...p.value,
  }));
  const keys: KeyMark[] = pendingKeys.map((k) => ({ tick: at(k), ...k.value }));
  if (tempos.length === 0) warnings.push('No tempo marking; playing at 120 bpm');
  uniqueStaffNames(staves);

  return {
    title,
    composer,
    format: 'musicxml',
    version,
    parts,
    staves,
    measures,
    voltas,
    notes: notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch),
    tempos: firstPerTick(tempos),
    dynamics: dynamics.sort((a, b) => a.tick - b.tick),
    pedals,
    keys: firstPerTick(keys),
    notation: null,
    warnings,
  };
}
