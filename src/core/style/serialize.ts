/**
 * Stylesheet AST (`parser.ts` の出力) → CSS テキストへの逆変換。
 *
 * これまで SSS は「CSS テキスト → AST → DrawingJson」の一方向にしか使われて
 * こなかった (migrate.ts は AST を経由せず文字列テンプレートで直接 CSS を書き出す)。
 * MCP の Semantic Style Patch (既存 diagram.css を意味のあるまま更新する) には、
 * 「テキストを丸ごと文字列置換しない」ために逆方向のシリアライズが要る。
 *
 * `order` でソートして元の記述順を保つ。Rule と @constraint が混在していても
 * 元通りの並びで書き戻す。
 */

import type { AtConstraint, Declaration, Rule, Stylesheet } from './types';

type Entry = { order: number; text: string };

export function serializeStylesheet(sheet: Stylesheet): string {
  const entries: Entry[] = [
    ...sheet.rules.map((r) => ({ order: r.order, text: serializeRule(r) })),
    ...sheet.atConstraints.map((c) => ({ order: c.order, text: serializeAtConstraint(c) })),
  ];
  entries.sort((a, b) => a.order - b.order);
  return `${entries.map((e) => e.text).join('\n\n')}\n`;
}

function serializeRule(rule: Rule): string {
  return `${rule.selector.raw} {\n${serializeDeclarations(rule.declarations)}\n}`;
}

function serializeAtConstraint(c: AtConstraint): string {
  return `@constraint ${c.id} {\n${serializeDeclarations(c.declarations)}\n}`;
}

function serializeDeclarations(decls: readonly Declaration[]): string {
  return decls.map((d) => `  ${d.property}: ${d.value};`).join('\n');
}
