import { ChangedElsewhereError, NotFoundError } from '@pcaa/shared';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { AuthExpiredError } from '../src/api/errors.ts';
import { units as english } from '../src/strings/en.ts';
import {
  inMandarin,
  itemLabelInMandarin,
  partNameInMandarin,
  practiceNoteInMandarin,
} from '../src/strings/zh-hant-tw-messages.ts';
import { strings, tips } from '../src/strings/zh-hant-tw.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const SOURCES = ['packages/shared/src', 'apps/server/src', 'apps/web/src'];
const HOLE = '7x';

const TECHNICAL = [
  'Cannot write to root folder',
  `Invalid configuration:\n${HOLE}`,
  `Invalid storage path segment: ${HOLE}`,
  'Missing #root element',
  'Missing file name',
  'Missing folder name',
  `Refusing path outside the data directory: ${HOLE}`,
  'The page the server gave is not the app of this build',
  `The server did not give ${HOLE}`,
  `unknown path operator ${HOLE}`,
  'useMetronome must be used inside MetronomeProvider',
  'useTimedSession must be used inside TimedSessionProvider',
];

const FINISHED_BY: Readonly<Record<string, (what: string) => string>> = {
  NotFoundError: (what) => new NotFoundError(what).message,
  ChangedElsewhereError: (what) => new ChangedElsewhereError(what, {}).message,
};

function sourceFiles(): string[] {
  return SOURCES.flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/.test(name) && !/^strings[./\\]/.test(name))
      .map((name) => join(ROOT, dir, name)),
  );
}

function textsIn(node: ts.Expression): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node))
    return [node.head.text + node.templateSpans.map((span) => HOLE + span.literal.text).join('')];
  if (ts.isConditionalExpression(node))
    return [...textsIn(node.whenTrue), ...textsIn(node.whenFalse)];
  return [];
}

const hasWords = (text: string) =>
  /[A-Za-z]{2,}/.test(text.replaceAll(HOLE, '').replace('HTTP', ''));

function messagesIn(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isNewExpression(node) && node.expression.getText().endsWith('Error')) {
      const finish = FINISHED_BY[node.expression.getText()] ?? ((text: string) => text);
      found.push(...(node.arguments ?? []).flatMap(textsIn).map(finish));
    } else if (
      ts.isCallExpression(node) &&
      /(^|\.)(warnings\.push|cutShort)$/.test(node.expression.getText())
    ) {
      found.push(...node.arguments.flatMap(textsIn));
    } else if (ts.isPropertyAssignment(node) && /^(error|reason)$/.test(node.name.getText())) {
      found.push(...textsIn(node.initializer));
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.left.getText().endsWith('Error')
    ) {
      found.push(...textsIn(node.right));
    } else if (
      ts.isReturnStatement(node) &&
      node.expression &&
      ts.isTemplateExpression(node.expression) &&
      basename(file) === 'sync-engine.ts'
    ) {
      found.push(...textsIn(node.expression));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.filter(hasWords);
}

const SAVERS = ['api/client.ts', 'storage/static-backend.ts', 'metronome/MetronomeProvider.tsx'];

function saveLabels(): string[] {
  return SAVERS.flatMap((file) => {
    const text = readFileSync(join(ROOT, 'apps/web/src', file), 'utf8');
    return [...text.matchAll(/(?:tracked|saves\.fail)\(\s*'([^']+)'/g)].map((m) => m[1] ?? '');
  });
}

describe('messages that start life in English', () => {
  it('are all translated, but for the few no player can meet', () => {
    const messages = [...new Set(sourceFiles().flatMap(messagesIn))];
    expect(messages.length).toBeGreaterThan(80);
    const untranslated = messages.filter((message) => inMandarin(message) === message);
    expect(untranslated.sort()).toEqual([...TECHNICAL].sort());
  });

  it('say in Mandarin what could not be saved, for every kind of save', () => {
    const labels = [...new Set(saveLabels())];
    expect(labels.length).toBeGreaterThan(10);
    const untranslated = labels.filter((label) =>
      inMandarin(`Could not save ${label}: Forbidden`).includes(label),
    );
    expect(untranslated).toEqual([]);
  });

  it('translate the reason inside a message as well', () => {
    expect(inMandarin('Could not save hard bits: Forbidden')).toBe(
      '困難片段沒有儲存成功：沒有權限',
    );
    expect(inMandarin(new AuthExpiredError().message)).toBe('登入已過期');
    expect(inMandarin('That .mscz file is not a zip archive (retrying)')).toBe(
      '這個 .mscz 檔案不是壓縮檔，可能已損壞（會自動重試）',
    );
    expect(tips.sync.placeNotSynced('502 Bad Gateway')).toContain('伺服器回應 502');
  });

  it('keep the file, the site and the number they name', () => {
    expect(strings.playAlong.warning('Staff 2 has 30 bars, the first has 32')).toBe(
      '⚠️ 第 2 行五線譜有 30 小節，第一行則有 32 小節',
    );
    expect(inMandarin('Could not reach musescore.com: Failed to fetch')).toBe(
      '連不上 musescore.com：連不上網路或伺服器',
    );
  });

  it('pass technical text nobody translated straight through', () => {
    expect(inMandarin('EBUSY: resource busy')).toBe('EBUSY: resource busy');
    expect(inMandarin('')).toBe('');
  });
});

describe('text kept in English and shown in Mandarin', () => {
  it('reads the play-along line of the practice log, also with loops', () => {
    expect(practiceNoteInMandarin('Play-along: Waltz.mscz, up to 80% speed')).toBe(
      '跟彈：Waltz.mscz，最快 80% 速度',
    );
    const bars = english.loopedTimes(english.loopBars(3, 6), 2);
    const beats = english.loopBeats(1, 2, 3, 4);
    expect(
      practiceNoteInMandarin(`Play-along: Waltz, looped ${bars}, ${beats}, up to 100% speed`),
    ).toBe('跟彈：Waltz，循環第 3–6 小節 ×2、第 1 小節第 2 拍 – 第 3 小節第 4 拍，最快 100% 速度');
  });

  it('leaves a note the player wrote as it is', () => {
    expect(practiceNoteInMandarin('Slow, hands apart')).toBe('Slow, hands apart');
    expect(itemLabelInMandarin('Waltz')).toBe('Waltz');
    expect(partNameInMandarin('Violin')).toBe('Violin');
  });

  it('names a hard bit in its piece, and a part with its hand', () => {
    expect(itemLabelInMandarin(english.session.nameIn('The run', 'Waltz'))).toBe(
      'Waltz 的「The run」',
    );
    expect(partNameInMandarin('Piano RH')).toBe('鋼琴 右手');
    expect(partNameInMandarin('Part 2 LH')).toBe('聲部 2 左手');
  });
});
