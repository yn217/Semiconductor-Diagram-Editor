import { describe, expect, it } from 'vitest';
import { tokenize } from '../../src/core/style/lexer';
import { parseStylesheet } from '../../src/core/style/parser';
import { matches, selectorOrigin } from '../../src/core/style/selector';
import { resolveEntityStyle, type CascadeIssue, type StylesheetSource } from '../../src/core/style/cascade';
import { compileToDrawingJson, compileConstraints } from '../../src/core/style/compile';
import type { StyleEntity } from '../../src/core/style/types';

describe('SSS Lexer', () => {
  it('識別子・文字列・数値+単位・記号を分割する', () => {
    const tokens = tokenize('symbol[type="ff"] { width: 64pt; scale: 100%; }');
    expect(tokens.map((t) => t.type)).toEqual([
      'ident', 'punct', 'ident', 'punct', 'string', 'punct', 'punct',
      'ident', 'punct', 'number', 'punct',
      'ident', 'punct', 'number', 'punct',
      'punct', 'eof',
    ]);
  });

  it('コメントを読み飛ばす', () => {
    const tokens = tokenize('/* comment */ diagram {}');
    expect(tokens[0]).toMatchObject({ type: 'ident', value: 'diagram' });
  });

  it('行番号を追跡する', () => {
    const tokens = tokenize('a\nb\nc');
    expect(tokens.map((t) => t.line)).toEqual([1, 2, 3, 3]);
  });
});

describe('SSS Parser', () => {
  it('単純な Rule をパースする', () => {
    const sheet = parseStylesheet('symbol[type="ff"] { fill: #dff3df; show-reset: true; }');
    expect(sheet.errors).toEqual([]);
    expect(sheet.rules).toHaveLength(1);
    const rule = sheet.rules[0]!;
    expect(rule.selector.keyword).toBe('symbol');
    expect(rule.selector.attrs).toEqual([{ attr: 'type', op: '=', value: 'ff' }]);
    expect(rule.declarations).toEqual([
      { property: 'fill', value: '#dff3df', line: 1 },
      { property: 'show-reset', value: 'true', line: 1 },
    ]);
  });

  it('複合 Selector ([type][variant]) をパースする', () => {
    const sheet = parseStylesheet('symbol[type="ff"][variant="dffr"] { show-reset: true; }');
    const rule = sheet.rules[0]!;
    expect(rule.selector.attrs).toEqual([
      { attr: 'type', op: '=', value: 'ff' },
      { attr: 'variant', op: '=', value: 'dffr' },
    ]);
  });

  it('tag の ~= をパースする', () => {
    const sheet = parseStylesheet('symbol[tag~="pipeline"] { fill: #dbeafe; }');
    expect(sheet.rules[0]!.selector.attrs).toEqual([{ attr: 'tag', op: '~=', value: 'pipeline' }]);
  });

  it('#stable-id をパースする', () => {
    const sheet = parseStylesheet('#ff-001 { scale: 120%; }');
    expect(sheet.rules[0]!.selector.id).toBe('ff-001');
  });

  it(':pseudo と :pseudo(arg) をパースする', () => {
    const sheet = parseStylesheet('symbol:selected { stroke: #175cd3; } symbol:problem(error) { stroke: red; }');
    expect(sheet.rules[0]!.selector.pseudo).toEqual({ name: 'selected', arg: undefined });
    expect(sheet.rules[1]!.selector.pseudo).toEqual({ name: 'problem', arg: 'error' });
  });

  it('@constraint をパースする', () => {
    const sheet = parseStylesheet(`
      @constraint pipeline-align {
        type: align;
        targets: #core-mux, #core-ff;
        alignment: vertical-center;
        strength: required;
        enabled: true;
      }
    `);
    expect(sheet.atConstraints).toHaveLength(1);
    const c = sheet.atConstraints[0]!;
    expect(c.id).toBe('pipeline-align');
    expect(c.declarations.find((d) => d.property === 'type')?.value).toBe('align');
    expect(c.declarations.find((d) => d.property === 'targets')?.value).toBe('#core-mux, #core-ff');
  });

  it('不正な Rule だけをスキップし後続を読み進める (Best Effort)', () => {
    const sheet = parseStylesheet(`
      symbol[unknown-attr="x"] { fill: red; }
      module { stroke: blue; }
    `);
    expect(sheet.errors.length).toBeGreaterThan(0);
    expect(sheet.rules).toHaveLength(1);
    expect(sheet.rules[0]!.selector.keyword).toBe('module');
  });

  it('不正な1 Declarationだけをスキップし他は適用する', () => {
    const sheet = parseStylesheet(
      'symbol[type="ff"] { fill: #dff3df; broken-no-colon-value; stroke-width: 2pt; }',
    );
    const rule = sheet.rules[0]!;
    expect(rule.declarations.map((d) => d.property)).toEqual(['fill', 'stroke-width']);
  });
});

describe('Selector matching', () => {
  const ff: StyleEntity = { kind: 'symbol', id: 'ff-001', type: 'ff', variant: 'dffr', tags: ['pipeline'], moduleName: 'cpu_core' };

  it('type selector がマッチする', () => {
    const sheet = parseStylesheet('symbol[type="ff"] {}');
    expect(matches(sheet.rules[0]!.selector, ff)).toBe(true);
    expect(matches(sheet.rules[0]!.selector, { ...ff, type: 'mux' })).toBe(false);
  });

  it('tag ~= がスペース区切り部分一致する', () => {
    const sheet = parseStylesheet('symbol[tag~="pipeline"] {}');
    expect(matches(sheet.rules[0]!.selector, ff)).toBe(true);
    expect(matches(sheet.rules[0]!.selector, { ...ff, tags: ['other'] })).toBe(false);
  });

  it('#id がマッチする', () => {
    const sheet = parseStylesheet('#ff-001 {}');
    expect(matches(sheet.rules[0]!.selector, ff)).toBe(true);
    expect(matches(sheet.rules[0]!.selector, { ...ff, id: 'ff-002' })).toBe(false);
  });

  it('selectorOrigin が指示書 §5.4 の tier を返す', () => {
    expect(selectorOrigin(parseStylesheet('symbol {}').rules[0]!.selector)).toBe('global');
    expect(selectorOrigin(parseStylesheet('symbol[type="ff"] {}').rules[0]!.selector)).toBe('type');
    expect(selectorOrigin(parseStylesheet('symbol[variant="dffr"] {}').rules[0]!.selector)).toBe('variant');
    expect(selectorOrigin(parseStylesheet('symbol[module-name="cpu_core"] {}').rules[0]!.selector)).toBe('moduleName');
    expect(selectorOrigin(parseStylesheet('symbol[tag~="pipeline"] {}').rules[0]!.selector)).toBe('tag');
    expect(selectorOrigin(parseStylesheet('symbol[instance-path="a/b"] {}').rules[0]!.selector)).toBe('instancePath');
    expect(selectorOrigin(parseStylesheet('#ff-001 {}').rules[0]!.selector)).toBe('stableId');
    // 複合: module-name と type が同時にあれば、より強い方 (module-name) が勝つ
    expect(
      selectorOrigin(parseStylesheet('symbol[module-name="cpu_core"][type="ff"] {}').rules[0]!.selector),
    ).toBe('moduleName');
  });
});

describe('Cascade (指示書 §5.4 優先順位)', () => {
  const entity: StyleEntity = { kind: 'symbol', id: 'ff-001', type: 'ff', variant: 'dffr', tags: ['pipeline'], moduleName: 'cpu_core' };

  function src(file: string, order: number, css: string): StylesheetSource {
    return { file, order, rules: parseStylesheet(css).rules };
  }

  it('Type より Variant が勝つ', () => {
    const sources = [src('a.css', 0, 'symbol[type="ff"] { fill: red; } symbol[variant="dffr"] { fill: blue; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('blue');
  });

  it('Variant より Tag が勝つ', () => {
    const sources = [src('a.css', 0, 'symbol[variant="dffr"] { fill: blue; } symbol[tag~="pipeline"] { fill: green; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('green');
  });

  it('Tag より Module名 が勝つ (指示書の表: Instance path > Tag > Module名 > Variant > Type)', () => {
    // 表は「上ほど強い」順で Instance path > Tag > Module名 と書かれているため、
    // Tag の方が Module名 より強い。ここでは Module名 単独 vs Tag 単独で Tag が勝つことを確認する
    const sources = [src('a.css', 0, 'symbol[module-name="cpu_core"] { fill: yellow; } symbol[tag~="pipeline"] { fill: green; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('green');
  });

  it('Stable ID が最も強い (built-in/global/type/variant/module/tag より優先)', () => {
    const sources = [src('a.css', 0, 'symbol { fill: a; } symbol[type="ff"] { fill: b; } #ff-001 { fill: c; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('c');
  });

  it('同一優先度では後読み込みの Stylesheet が勝つ', () => {
    const sources = [src('a.css', 0, 'symbol[type="ff"] { fill: a; }'), src('b.css', 1, 'symbol[type="ff"] { fill: b; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('b');
  });

  it('同一ファイル内では後に記載された Rule が勝つ', () => {
    const sources = [src('a.css', 0, 'symbol[type="ff"] { fill: a; } symbol[type="ff"] { fill: b; }')];
    const resolved = resolveEntityStyle(entity, sources, []);
    expect(resolved.get('fill')?.value).toBe('b');
  });

  it('未知プロパティは1件だけ Issue になり、他のプロパティは適用される', () => {
    const sources = [src('a.css', 0, 'symbol[type="ff"] { fill: red; unknown-property: 123; stroke-width: 2pt; }')];
    const issues: CascadeIssue[] = [];
    const resolved = resolveEntityStyle(entity, sources, issues);
    expect(resolved.get('fill')?.value).toBe('red');
    expect(resolved.get('stroke-width')?.value).toBe('2pt');
    expect(resolved.has('unknown-property')).toBe(false);
    expect(issues.some((i) => i.property === 'unknown-property')).toBe(true);
  });
});

describe('compileToDrawingJson', () => {
  it('module/module-label/module-port/symbol/junction を DrawingJson へ変換する', () => {
    const css = `
      module {
        stroke: #52606d;
        content-padding-top: 48pt;
        content-padding-left: 64pt;
      }
      module-label { show-module-name: true; show-instance-name: false; }
      module-port { shape: inset-tab; gap: 0pt; show-label: true; }
      symbol[type="ff"] { width: 64pt; height: 72pt; }
      symbol[type="mux"] { show-select-triangle: false; }
      junction { shape: circle; diameter: 6pt; }
    `;
    const issues: CascadeIssue[] = [];
    const drawing = compileToDrawingJson(
      [{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }],
      issues,
    );
    expect((drawing as any).module.depthStyles[0].stroke).toBe('#52606d');
    expect((drawing as any).module.contentPadding.top).toEqual({ mode: 'fixed', value: 48 });
    expect((drawing as any).module.labels.showModuleName).toBe(true);
    expect((drawing as any).module.labels.showInstanceName).toBe(false);
    expect((drawing as any).modulePorts.presentation).toBe('inset-tab');
    expect((drawing as any).symbols.ff.width).toBe(64);
    expect((drawing as any).symbols.ff.height).toBe(72);
    expect((drawing as any).junctions.diameter).toBe(6);
    // scale/show-select-triangle は現状の DrawingJson に未対応のため Issue が出る
    expect(issues.some((i) => i.message.includes('show-select-triangle'))).toBe(true);
  });

  /**
   * Phase 11 §11.5: `circuitSymbols` を渡すと fill/stroke/stroke-width は
   * `cascade.ts` の tier 優先度で解決されるようになった (以前は宣言順で後勝ちの
   * だけで、tag/variant/module-name の優先度が type より弱いことがあった)。
   * ここでは「優先度の低い selector をファイルの後ろに書いても、優先度の高い
   * selector が勝つ」ことを確認する — 宣言順だけを見る旧実装ならこのテストは
   * 逆の結果 (typeColor が勝つ) になっていたはず。
   */
  it('circuitSymbols 経由で fill を tier 優先度で解決する (宣言順ではなく優先度が勝つ)', () => {
    const css = `
      symbol[tag~="pipeline"] { fill: #tagcolor; }
      symbol[type="ff"] { fill: #typecolor; }
    `;
    const issues: CascadeIssue[] = [];
    const drawing = compileToDrawingJson(
      [{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }],
      issues,
      [{ id: 'ff-001', type: 'ff', tags: ['pipeline'] }],
    );
    expect((drawing as any).symbols.fills.sequential).toBe('#tagcolor');
  });

  it('circuitSymbols 経由で variant selector (type 属性を持たない) も正しく type の category へ畳み込まれる', () => {
    const css = `symbol[variant="dffr"] { fill: #variantcolor; }`;
    const drawing = compileToDrawingJson(
      [{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }],
      [],
      [{ id: 'ff-001', type: 'ff', variant: 'dffr' }],
    );
    expect((drawing as any).symbols.fills.sequential).toBe('#variantcolor');
  });

  it('symbol の stroke を type selector で書くと、fill と同じく type (category) 単位で解決される (以前は全 type 共通の1値に潰れていた Schema/Runtime 不整合を修正)', () => {
    const css = `
      symbol[type="ff"] { stroke: #111111; }
      symbol[type="mux"] { stroke: #222222; }
    `;
    const drawing = compileToDrawingJson(
      [{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }],
      [],
      [
        { id: 'ff-001', type: 'ff' },
        { id: 'mux-001', type: 'mux' },
      ],
    );
    // sequential (ff) と mux で別々の値になる — 以前は片方が両方を上書きしていた
    expect((drawing as any).symbols.strokes.sequential).toBe('#111111');
    expect((drawing as any).symbols.strokes.mux).toBe('#222222');
    // グローバル既定 (symbols.stroke) はどの category にも上書きが無い type 用の
    // フォールバックで、今回は type 指定のみなので設定されない
    expect((drawing as any).symbols.stroke).toBeUndefined();
  });

  it('type 指定の無い plain な symbol { stroke } は、上書きが無い category 全体の既定値になる', () => {
    const css = `
      symbol { stroke: #999999; }
      symbol[type="ff"] { stroke: #111111; }
    `;
    const drawing = compileToDrawingJson(
      [{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }],
      [],
      [
        { id: 'ff-001', type: 'ff' },
        { id: 'mux-001', type: 'mux' },
      ],
    );
    // ff は type 指定が勝つ、mux は type 指定が無いのでグローバル既定 (#999999) を使う
    expect((drawing as any).symbols.strokes.sequential).toBe('#111111');
    expect((drawing as any).symbols.stroke).toBe('#999999');
    // mux 用の category 別上書きは無い (resolveSymbolStyle 側で symbols.stroke を
    // フォールバックとして使う)
    expect((drawing as any).symbols.strokes?.mux).toBeUndefined();
  });

  it('circuitSymbols を渡さなければ従来どおり宣言順 (後勝ち) のまま (後方互換)', () => {
    const css = `
      symbol[tag~="pipeline"] { fill: #tagcolor; }
      symbol[type="ff"] { fill: #typecolor; }
    `;
    const drawing = compileToDrawingJson([{ file: 'diagram.css', order: 0, sheet: parseStylesheet(css) }], []);
    // typeAttr 経由の単純畳み込みなので #typecolor が最後に適用されて勝つ
    expect((drawing as any).symbols.fills.sequential).toBe('#typecolor');
  });
});

describe('compileConstraints', () => {
  it('@constraint を ConstraintJson[] へ変換し targets を解決する', () => {
    const css = `
      @constraint pipeline-align {
        type: align;
        targets: #ff-001, #ff-002;
        alignment: vertical-center;
        strength: required;
      }
    `;
    const sheet = parseStylesheet(css);
    const constraints = compileConstraints(
      [{ file: 'diagram.css', order: 0, sheet }],
      [{ id: 'ff-001', type: 'ff' }, { id: 'ff-002', type: 'ff' }],
      [],
    );
    expect(constraints).toHaveLength(1);
    expect(constraints[0]).toMatchObject({
      id: 'pipeline-align',
      type: 'align',
      strength: 'required',
      alignment: 'vertical-center',
    });
    expect(new Set(constraints[0]!.entities)).toEqual(new Set(['ff-001', 'ff-002']));
  });

  it('type selector で targets を解決する', () => {
    const css = `
      @constraint sync-spacing {
        type: distribute;
        targets: symbol[type="ff"][tag~="synchronizer"];
        axis: horizontal;
      }
    `;
    const sheet = parseStylesheet(css);
    const constraints = compileConstraints(
      [{ file: 'diagram.css', order: 0, sheet }],
      [
        { id: 'ff-a', type: 'ff', tags: ['synchronizer'] },
        { id: 'ff-b', type: 'ff', tags: ['synchronizer'] },
        { id: 'ff-c', type: 'ff', tags: [] },
      ],
      [],
    );
    expect(new Set(constraints[0]!.entities)).toEqual(new Set(['ff-a', 'ff-b']));
  });

  it('不正な type の @constraint はスキップされ Issue が出る', () => {
    const sheet = parseStylesheet('@constraint bad { type: not-a-real-type; }');
    const issues: CascadeIssue[] = [];
    const constraints = compileConstraints([{ file: 'diagram.css', order: 0, sheet }], [], issues);
    expect(constraints).toHaveLength(0);
    expect(issues.length).toBeGreaterThan(0);
  });
});
