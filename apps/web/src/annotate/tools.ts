import type { STAMP_GLYPHS } from '@pcaa/shared';

export type Tool =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'stamp';

export type SizeName = 'S' | 'M' | 'L';
export type Glyph = (typeof STAMP_GLYPHS)[number];

export interface ToolState {
  tool: Tool;
  colour: string;
  highlightColour: string;
  size: SizeName;
  glyph: Glyph;
}

export const COLOURS = ['#1d1533', '#e0213f', '#6d3df2', '#0f8f80', '#2f6fe0', '#e8780c'] as const;
export const HIGHLIGHTS = ['#ffd400', '#7cf0a0', '#ff8fb0', '#8fd3ff'] as const;

export const SIZES: Record<
  'pen' | 'highlighter' | 'shape' | 'text' | 'stamp',
  Record<SizeName, number>
> = {
  pen: { S: 1.6, M: 3, L: 5.5 },
  highlighter: { S: 9, M: 15, L: 24 },
  shape: { S: 1.5, M: 2.5, L: 4 },
  text: { S: 12, M: 16, L: 24 },
  stamp: { S: 15, M: 21, L: 30 },
};

export const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  p: 'pen',
  h: 'highlighter',
  e: 'eraser',
  t: 'text',
  l: 'line',
  a: 'arrow',
  r: 'rect',
  o: 'ellipse',
  s: 'stamp',
};

export const TOOL_FACES: Record<Tool, { icon: string; key: string }> = {
  select: { icon: '↖', key: 'V' },
  pen: { icon: '✎', key: 'P' },
  highlighter: { icon: '▍', key: 'H' },
  eraser: { icon: '⌫', key: 'E' },
  text: { icon: 'T', key: 'T' },
  line: { icon: '╱', key: 'L' },
  arrow: { icon: '➚', key: 'A' },
  rect: { icon: '▭', key: 'R' },
  ellipse: { icon: '◯', key: 'O' },
  stamp: { icon: '★', key: 'S' },
};

export const defaultToolState = (): ToolState => ({
  tool: 'pen',
  colour: COLOURS[1],
  highlightColour: HIGHLIGHTS[0],
  size: 'M',
  glyph: '1',
});
