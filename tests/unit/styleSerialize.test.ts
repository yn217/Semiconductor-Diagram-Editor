import { describe, expect, it } from 'vitest';
import { parseStylesheet } from '../../src/core/style/parser';
import { serializeStylesheet } from '../../src/core/style/serialize';

describe('serializeStylesheet', () => {
  it('Rule を CSS テキストへ戻す', () => {
    const sheet = parseStylesheet('symbol[type="ff"] {\n  stroke: #333;\n  stroke-width: 2pt;\n}\n');
    const out = serializeStylesheet(sheet);
    expect(out).toContain('symbol[type="ff"] {');
    expect(out).toContain('stroke: #333;');
    expect(out).toContain('stroke-width: 2pt;');

    // 往復させても意味的に等価 (Rule 数・selector・宣言が一致)
    const reparsed = parseStylesheet(out);
    expect(reparsed.rules).toHaveLength(1);
    expect(reparsed.rules[0]!.selector.raw).toBe(sheet.rules[0]!.selector.raw);
    expect(reparsed.rules[0]!.declarations.map((d) => `${d.property}:${d.value}`)).toEqual(
      sheet.rules[0]!.declarations.map((d) => `${d.property}:${d.value}`),
    );
  });

  it('@constraint も往復できる', () => {
    const sheet = parseStylesheet('@constraint c1 {\n  type: align;\n  targets: #a, #b;\n}\n');
    const out = serializeStylesheet(sheet);
    const reparsed = parseStylesheet(out);
    expect(reparsed.atConstraints).toHaveLength(1);
    expect(reparsed.atConstraints[0]!.id).toBe('c1');
  });

  it('複数 Rule の記述順を保つ', () => {
    const css = 'symbol {\n  stroke: #111;\n}\n\nmodule {\n  stroke-width: 1pt;\n}\n';
    const sheet = parseStylesheet(css);
    const out = serializeStylesheet(sheet);
    expect(out.indexOf('symbol {')).toBeLessThan(out.indexOf('module {'));
  });
});
