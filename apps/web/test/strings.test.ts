import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as mandarin from '../src/strings/zh-hant-tw.ts';
import { names, strings, tips, units } from '../src/strings.ts';

const SRC = join(import.meta.dirname, '..', 'src');
const LEADING_EMOJI = /^(\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]️?⃣)/u;
const PLAIN_ATTRIBUTES = new Set(['title', 'aria-label', 'placeholder', 'alt', 'label']);

type Leaf = string | ((...args: never[]) => string);
interface Tree {
  readonly [key: string]: Leaf | Tree | readonly string[];
}

function isLines(value: unknown): value is readonly string[] {
  return Array.isArray(value);
}

const SAMPLE: readonly unknown[] = [7, 'x', 3, 'y'];
const DISTINCT = [101, 202, 303, 404, 505, 606];
const REAL_SAMPLES: Readonly<Record<string, readonly unknown[]>> = {
  'source.day': ['2026-12-03'],
  keyName: ['B♭', false],
};

function leaves(tree: Tree, sample = SAMPLE, path: string[] = []): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
    const at = [...path, key];
    if (typeof value === 'string') return [[at.join('.'), value]];
    if (isLines(value))
      return value.map((line, i): [string, string] => [[...at, String(i)].join('.'), line]);
    if (typeof value === 'function') {
      const given = REAL_SAMPLES[at.join('.')] ?? sample;
      return [[at.join('.'), String((value as (...args: unknown[]) => unknown)(...given))]];
    }
    return leaves(value, sample, at);
  });
}

const everyLeaf = (words: Record<string, Tree>, sample = SAMPLE): [string, string][] =>
  Object.entries(words).flatMap(([kind, tree]) =>
    leaves(tree, sample).map(([path, text]): [string, string] => [`${kind}.${path}`, text]),
  );

const ENGLISH = { strings, tips, units };
const MANDARIN = { strings: mandarin.strings, tips: mandarin.tips, units: mandarin.units };
const LANGUAGES = [
  ['English', ENGLISH],
  ['Mandarin', MANDARIN],
] as const;

const SAME_IN_BOTH = [
  'strings.playAlong.exportXml',
  'strings.playAlong.exportMidi',
  'strings.nav.metronomeRunning',
  'strings.log.bpm',
  'strings.tuner.tunings.dadgad',
  'tips.source.urlPlaceholder',
  'tips.find.placeholder',
  'units.bpm',
  'units.plusBpm',
];

const SIMPLIFIED = new Set(
  '们这个说时间过还进对开关会发现问题应该没书写读听见线级给经总结录节练习乐谱长选择删储载传档资夹设览网页键盘单标调弹钢动图层颜红绿显区据与从为无电脑视频声轨适边让请号数当点实确认变头环复暂续断转换检测记务错误尝试欢样统闭启际阶组织随机轮扫饰杂优势毕竟顺继圆扩缩满灯阳阴强华',
);
const MAINLAND =
  /保存|默認|屏幕|視頻|音頻|網絡|信息|鼠標|用戶|質量|搜索|導入|導出|文件|文檔|加載|激活|菜單|設置|登錄|軟件|硬件|服務器|數據|打印|鏈接|程序|您/;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

function hasWords(text: string): boolean {
  return /[A-Za-z]{2,}|\p{Script=Han}/u.test(text);
}

function isTextLiteral(node: ts.Expression): boolean {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node)
  );
}

const TEXT_PROPERTIES = new Set(['label', 'title', 'text', 'placeholder', 'name', 'detail']);

function literalText(node: ts.Expression): string {
  if (ts.isTemplateExpression(node))
    return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' ');
  return node.getText();
}

function textLeaves(node: ts.Expression): ts.Expression[] {
  if (isTextLiteral(node)) return hasWords(literalText(node)) ? [node] : [];
  if (ts.isParenthesizedExpression(node)) return textLeaves(node.expression);
  if (ts.isConditionalExpression(node))
    return [...textLeaves(node.whenTrue), ...textLeaves(node.whenFalse)];
  if (
    ts.isBinaryExpression(node) &&
    [
      ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
    ].includes(node.operatorToken.kind)
  )
    return textLeaves(node.right);
  return [];
}

function inlineText(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const where = (node: ts.Node) =>
    `${relative(SRC, file)}:${String(source.getLineAndCharacterOfPosition(node.getStart()).line + 1)}`;
  const report = (node: ts.Node, label: string) => {
    found.push(`${where(node)} ${label}`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && hasWords(node.text)) {
      report(node, JSON.stringify(node.text.trim()));
    } else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      for (const leaf of textLeaves(node.expression)) report(leaf, leaf.getText());
    } else if (
      ts.isJsxAttribute(node) &&
      PLAIN_ATTRIBUTES.has(node.name.getText()) &&
      node.initializer
    ) {
      const value = ts.isJsxExpression(node.initializer)
        ? node.initializer.expression
        : node.initializer;
      if (value)
        for (const leaf of textLeaves(value))
          report(leaf, `${node.name.getText()}=${leaf.getText()}`);
    } else if (
      ts.isCallExpression(node) &&
      /^set[A-Z]/.test(node.expression.getText()) &&
      node.arguments[0]
    ) {
      for (const leaf of textLeaves(node.arguments[0]))
        report(leaf, `${node.expression.getText()}(${leaf.getText()})`);
    } else if (ts.isReturnStatement(node) && node.expression) {
      for (const leaf of textLeaves(node.expression)) report(leaf, `return ${leaf.getText()}`);
    } else if (
      ts.isPropertyAssignment(node) &&
      TEXT_PROPERTIES.has(node.name.getText()) &&
      !ts.isJsxAttribute(node.parent)
    ) {
      for (const leaf of textLeaves(node.initializer))
        report(leaf, `${node.name.getText()}: ${leaf.getText()}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe.each(LANGUAGES)('UI strings in %s', (_language, { strings, tips, units }) => {
  it('start every visible string with an emoji', () => {
    const missing = leaves(strings).filter(([, text]) => !LEADING_EMOJI.test(text));
    expect(missing).toEqual([]);
  });

  it('keep tooltips, placeholders and screen-reader labels plain', () => {
    const decorated = [...leaves(tips), ...leaves(units)].filter(([, text]) =>
      LEADING_EMOJI.test(text),
    );
    expect(decorated).toEqual([]);
  });

  it('name the gap click the same on the metronome and in the play-along', () => {
    expect(strings.playAlong.gap).toBe(strings.metronome.gap);
  });

  it('write the tempo unit as bpm, never BPM', () => {
    const loud = [...leaves(strings), ...leaves(tips), ...leaves(units)].filter(([, text]) =>
      /\bBPM\b/.test(text),
    );
    expect(loud).toEqual([]);
  });

  it('use the same words for a thing wherever it is named', () => {
    const button = strings.recording.record.replace(/^\S+\s/, '');
    expect(tips.recording.panel).toBe(button);
    expect(tips.recording.record.startsWith(button)).toBe(true);
  });
});

describe('UI strings', () => {
  it('keep the English names that have settled', () => {
    expect(strings.playAlong.gap).toBe('🤫 Gap click');
    expect(tips.session.panel).toBe('Timed practice session');
    expect(strings.recording.record).toBe('🎙️ Record myself');
    expect(leaves(names).length).toBeGreaterThan(0);
  });

  it('come from strings.ts, never typed inline in a component', () => {
    expect(tsxFiles(SRC).flatMap(inlineText)).toEqual([]);
  });
});

describe('the Mandarin', () => {
  const english = everyLeaf(ENGLISH);
  const chinese = new Map(everyLeaf(MANDARIN));

  it('has every string the English has, and no other', () => {
    expect([...chinese.keys()].sort()).toEqual(english.map(([path]) => path).sort());
  });

  it('starts each visible string with the same emoji as the English', () => {
    const emojiOf = (text = '') => text.split(' ')[0];
    const different = english
      .filter(([path]) => path.startsWith('strings.'))
      .filter(([path, text]) => emojiOf(text) !== emojiOf(chinese.get(path)))
      .map(([path, text]) => [path, text, chinese.get(path)]);
    expect(different).toEqual([]);
  });

  it('leaves nothing in English but names, units and examples', () => {
    const words = (text: string) => /[A-Za-z]{2,}/.test(text);
    const same = english.filter(([path, text]) => words(text) && chinese.get(path) === text);
    expect(same.map(([path]) => path).sort()).toEqual([...SAME_IN_BOTH].sort());
  });

  it('shows every number and name the English shows', () => {
    const numbered = new Map(everyLeaf(MANDARIN, DISTINCT));
    const dropped = everyLeaf(ENGLISH, DISTINCT).flatMap(([path, text]) =>
      DISTINCT.map(String)
        .filter((given) => text.includes(given) && !numbered.get(path)?.includes(given))
        .map((given) => `${path} drops argument ${given}: ${numbered.get(path) ?? ''}`),
    );
    expect(dropped).toEqual([]);
  });

  it('is written as in Taiwan: no simplified characters and no mainland words', () => {
    const table = readFileSync(join(SRC, 'strings', 'zh-hant-tw-messages.ts'), 'utf8');
    const texts: [string, string][] = [...chinese, ['messages', table]];
    const wrong = texts.flatMap(([path, text]) => [
      ...[...SIMPLIFIED].filter((letter) => text.includes(letter)).map((letter) => [path, letter]),
      ...(MAINLAND.exec(text) ?? []).map((word) => [path, word]),
    ]);
    expect(wrong).toEqual([]);
  });
});
