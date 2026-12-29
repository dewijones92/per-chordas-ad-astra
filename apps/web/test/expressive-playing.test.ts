import { describe, expect, it } from 'vitest';
import { parseScoreText } from '../src/music/load.ts';
import { pedalSpans, stopWhenStruckAgain } from '../src/music/pedal.ts';
import { buildPerformance } from '../src/music/performance.ts';
import { interpret } from '../src/music/like-a-person.ts';
import { tuneOf } from '../src/music/voicing.ts';

const pedal = (type: string) =>
  `<direction><direction-type><pedal type="${type}"/></direction-type></direction>`;
const damper = (value: string) => `<sound damper-pedal="${value}"/>`;
const note = (step: string, octave: number, quarters = 1, extra = '', attributes = '') =>
  `<note${attributes}>${extra.includes('<chord/>') ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${String(octave)}</octave></pitch><duration>${String(quarters)}</duration><staff>1</staff>${extra.replace('<chord/>', '')}</note>`;
const bar = (body: string) => `<measure number="1">${body}</measure>`;
const SETUP =
  '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><sound tempo="60"/>';
const score = (...bars: string[]) =>
  parseScoreText(
    `<score-partwise><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${bars.join('')}</part></score-partwise>`,
  );
const played = (...bars: string[]) => buildPerformance(score(...bars)).notes;
const rings = (...bars: string[]) =>
  played(...bars).map((n) => [n.pitch, n.end, n.soundEnd ?? n.end]);

describe('the pedal', () => {
  const PEDALLED = [
    [60, 1, 2],
    [62, 2, 2],
    [64, 3, 4],
    [65, 4, 4],
    [67, 8, 8],
  ];

  it('lets a note ring until the pedal is changed or lifted, and leaves its own end alone', () => {
    expect(
      rings(
        bar(
          `${SETUP}${pedal('start')}${note('C', 4)}${note('D', 4)}${pedal('change')}${note('E', 4)}${note('F', 4)}`,
        ),
        bar(`${pedal('stop')}${note('G', 4, 4)}`),
      ),
    ).toEqual(PEDALLED);
  });

  it('reads the pedal written only as sound the same way', () => {
    expect(
      rings(
        bar(
          `${SETUP}${damper('yes')}${note('C', 4)}${note('D', 4)}${damper('no')}${damper('yes')}${note('E', 4)}${note('F', 4)}`,
        ),
        bar(`${damper('no')}${note('G', 4, 4)}`),
      ),
    ).toEqual(PEDALLED);
  });

  it('ends a ringing key when it is struck again, and lets the new one ring on', () => {
    const early = { pitch: 60, startTick: 0, soundEndTick: 1920 };
    const again = { pitch: 60, startTick: 480, soundEndTick: 960 };
    const other = { pitch: 64, startTick: 480, soundEndTick: 1920 };
    stopWhenStruckAgain([early, again, other]);
    expect([early, again, other].map((n) => n.soundEndTick)).toEqual([480, 1920, 1920]);
  });

  const down = { tick: 0, measure: 0, part: 0, move: 'down' as const };
  const bars = (...measures: number[]) =>
    measures.map((measure, i) => ({
      measure,
      start: i * 1920,
      end: (i + 1) * 1920,
      written: measure * 1920,
    }));

  it('goes down and up again each time a repeated bar is played', () => {
    const up = { tick: 2880, measure: 1, part: 0, move: 'up' as const };
    expect(pedalSpans([down, up], bars(0, 1, 0, 1))).toEqual([
      { from: 0, to: 2880 },
      { from: 3840, to: 6720 },
    ]);
  });

  it('is lifted at a jump and is still down after it when the bar there is written under it', () => {
    const up = { tick: 4320, measure: 2, part: 0, move: 'up' as const };
    expect(pedalSpans([up, down], bars(0, 2))).toEqual([
      { from: 0, to: 1920 },
      { from: 1920, to: 2400 },
    ]);
  });

  it('is lifted at the end of the music when nobody wrote that down', () => {
    expect(pedalSpans([down], bars(0, 1))).toEqual([{ from: 0, to: 3840 }]);
  });
});

describe('how loud each note is', () => {
  it('follows the loudness written on the note itself, and leaves out one written as silent', () => {
    const velocities = played(
      bar(
        `${SETUP}${note('C', 4, 1, '', ' dynamics="50"')}${note('D', 4, 1, '', ' dynamics="0"')}${note('E', 4, 1, '', ' dynamics="100"')}${note('F', 4)}`,
      ),
    ).map((n) => [n.pitch, n.velocity]);
    expect(velocities.slice(0, 2)).toEqual([
      [60, 45],
      [64, 90],
    ]);
    expect(velocities).toHaveLength(3);
  });

  const TWO_HANDS = (left = '', right = '') =>
    bar(
      `${SETUP.replace('</time>', '</time><staves>2</staves>')}${note('C', 5, 4, '', right)}${note('G', 5, 4, '<chord/>', right)}<backup><duration>4</duration></backup>${note('C', 3, 4, '', left).replace('<staff>1', '<staff>2')}`,
    );
  const loudness = (style: 'person' | 'written', ...attributes: string[]) => {
    const twoHands = score(TWO_HANDS(...attributes));
    const { perf } = interpret(twoHands, buildPerformance(twoHands), null, style);
    expect(perf.notes.map((n) => n.pitch)).toEqual([48, 72, 79]);
    return perf.notes.map((n) => n.velocity);
  };

  it('brings out the top of the right hand when the file says nothing about single notes', () => {
    const [left = 0, inner = 0, tune = 0] = loudness('person');
    expect(tune).toBeGreaterThan(40);
    expect(inner).toBeLessThan(tune * 0.85);
    expect(left).toBeLessThan(tune * 0.85);
  });

  it('leaves the loudness alone when the file gives it note by note', () => {
    expect(loudness('person', ' dynamics="50"', ' dynamics="80"')).toEqual([45, 72, 72]);
  });

  it('is the same for every note when the music is to be played exactly as written', () => {
    expect(new Set(loudness('written')).size).toBe(1);
  });

  it('does not take a lower note under a held one for the tune', () => {
    const held = { pitch: 84, start: 0, end: 2 };
    const under = { pitch: 76, start: 1, end: 2 };
    const next = { pitch: 74, start: 2, end: 3 };
    expect([...tuneOf([held, under, next])]).toEqual([held, next]);
  });
});

describe('a rolled chord', () => {
  const chord = (sign: string, quarters = 2) => {
    const notations = `<notations>${sign}</notations>`;
    return bar(
      `${SETUP}${note('C', 4, quarters, notations)}${note('E', 4, quarters, `<chord/>${notations}`)}${note('G', 4, quarters, `<chord/>${notations}`)}`,
    );
  };
  const starts = (sign: string) =>
    played(chord(sign)).map((n) => Math.round((n.soundStart ?? n.start) * 1000));

  it('starts its notes one after the other, from the bottom or from the top', () => {
    expect(starts('<arpeggiate/>')).toEqual([0, 60, 120]);
    expect(starts('<arpeggiate direction="down"/>')).toEqual([120, 60, 0]);
  });

  it('and a pedal change nothing for what is drawn and judged', () => {
    const places = (notes: ReturnType<typeof played>) => notes.map((n) => [n.start, n.end]);
    const plain = chord('');
    const signed = chord('<arpeggiate/>').replace('<note>', `${pedal('start')}<note>`);
    expect(places(played(signed))).toEqual(places(played(plain)));
  });
});
