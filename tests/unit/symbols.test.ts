/**
 * Symbol ライブラリの検証。
 *
 * 図の見た目そのものはテストで断定しにくいが、「配線が成立するか」は
 * 幾何的に検証できる。全 def に共通で課す不変条件と、仕様書 §6 が
 * 名指しで要求している個別要件の両方を確かめる。
 */

import { describe, expect, it } from 'vitest';

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { allDefs, instantiate, lookup, createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { toSvgString } from '../../src/core/symbols/svg';
import { extentsOf, isEmpty } from '../../src/core/symbols/extents';
import type { SvgNode, SymbolDef, SymbolProps } from '../../src/core/symbols/types';

// it.each(allDefs()) は describe の評価時に展開されるため、
// beforeAll ではなく import 直後に登録しないと 0 件になる。
registerBuiltinSymbols();

const style = DEFAULT_SYMBOL_STYLE;

/** SVG 文字列にして中身を検査する。図形の意図を言葉で確かめるための道具。 */
function renderToString(def: SymbolDef, props: SymbolProps = {}): string {
  const size = def.measure(props, style);
  const ports = def.ports(props, style);
  return toSvgString(def.render(props, style, { size, ports, style }));
}

function countTag(node: SvgNode, tag: string): number {
  let n = node.tag === tag ? 1 : 0;
  for (const c of node.children ?? []) n += countTag(c, tag);
  return n;
}

function tree(def: SymbolDef, props: SymbolProps = {}): SvgNode {
  const size = def.measure(props, style);
  return def.render(props, style, { size, ports: def.ports(props, style), style });
}

// ---------------------------------------------------------------- 共通不変条件

describe('全 SymbolDef が満たすべき条件', () => {
  it('ライブラリが登録されている', () => {
    expect(allDefs().length).toBeGreaterThan(30);
  });

  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: サイズが正の値である',
    (_name, def) => {
      const size = def.measure({}, style);
      expect(size.w).toBeGreaterThan(0);
      expect(size.h).toBeGreaterThan(0);
    },
  );

  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: 全ポートが外形の内側に収まる',
    (_name, def) => {
      const size = def.measure({}, style);
      for (const p of def.ports({}, style)) {
        expect(p.at.x, `${p.name}.x`).toBeGreaterThanOrEqual(0);
        expect(p.at.x, `${p.name}.x`).toBeLessThanOrEqual(size.w);
        expect(p.at.y, `${p.name}.y`).toBeGreaterThanOrEqual(0);
        expect(p.at.y, `${p.name}.y`).toBeLessThanOrEqual(size.h);
      }
    },
  );

  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: ポート名が重複しない',
    (_name, def) => {
      const names = def.ports({}, style).map((p) => p.name);
      expect(new Set(names).size).toBe(names.length);
    },
  );

  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: ポートが宣言した辺の上に載っている',
    (_name, def) => {
      const size = def.measure({}, style);
      for (const p of def.ports({}, style)) {
        if (p.side === 'left') expect(p.at.x, p.name).toBeCloseTo(0);
        if (p.side === 'right') expect(p.at.x, p.name).toBeCloseTo(size.w);
        if (p.side === 'top') expect(p.at.y, p.name).toBeCloseTo(0);
        if (p.side === 'bottom') expect(p.at.y, p.name).toBeCloseTo(size.h);
      }
    },
  );

  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: 描画が例外を投げず、空でない SVG を返す',
    (_name, def) => {
      const svg = renderToString(def);
      expect(svg.length).toBeGreaterThan(20);
      expect(svg).toContain('<');
    },
  );

  // 内部で複数部品を組む複合シンボル (ICG / Edge Detector / Async FIFO) は
  // 座標をベタ書きするため、寸法を変えたときに枠外へ出やすい。
  // 明示座標が箱に収まっていることを機械的に押さえておく。
  it.each(allDefs().map((d) => [`${d.type}/${d.variant}`, d] as const))(
    '%s: 描画が measure() の箱からはみ出さない',
    (name, def) => {
      const size = def.measure({}, style);
      const e = extentsOf(tree(def));
      if (isEmpty(e)) return;

      // 線幅とバブルの逃げ分だけ許容する
      const slack = 6;
      expect(e.minX, `${name} 左`).toBeGreaterThanOrEqual(-slack);
      expect(e.minY, `${name} 上`).toBeGreaterThanOrEqual(-slack);
      expect(e.maxX, `${name} 右`).toBeLessThanOrEqual(size.w + slack);
      expect(e.maxY, `${name} 下`).toBeLessThanOrEqual(size.h + slack);
    },
  );
});

// ---------------------------------------------------------------- §6.1 論理ゲート

describe('論理ゲート (仕様書 §6.1)', () => {
  it('7種のゲートが揃っている', () => {
    for (const v of ['and', 'or', 'xor', 'not', 'nand', 'nor', 'xnor']) {
      expect(lookup('logic', v), v).toBeDefined();
    }
  });

  it('形状内部に機能名を表示する', () => {
    expect(renderToString(lookup('logic', 'and')!)).toContain('>AND<');
    expect(renderToString(lookup('logic', 'xnor')!)).toContain('>XNOR<');
  });

  it('小型化してもフォントを縮めるだけで非表示にしない', () => {
    const def = lookup('logic', 'xnor')!;
    const tiny = { ...style, gate: { w: 22, h: 18 } };
    const size = def.measure({}, tiny);
    const svg = toSvgString(def.render({}, tiny, { size, ports: def.ports({}, tiny), style: tiny }));

    expect(svg).toContain('>XNOR<');
    const m = /font-size="([\d.]+)"/.exec(svg);
    expect(Number(m![1])).toBeGreaterThanOrEqual(tiny.internalLabel.min);
  });

  it('否定ゲートだけがバブルを持つ', () => {
    expect(countTag(tree(lookup('logic', 'and')!), 'circle')).toBe(0);
    expect(countTag(tree(lookup('logic', 'nand')!), 'circle')).toBe(1);
    expect(countTag(tree(lookup('logic', 'nor')!), 'circle')).toBe(1);
  });

  it('inputCount で入力数と縦寸が増える', () => {
    const def = lookup('logic', 'and')!;
    const two = def.ports({ inputCount: 2 }, style).filter((p) => p.direction === 'input');
    const five = def.ports({ inputCount: 5 }, style).filter((p) => p.direction === 'input');

    expect(two).toHaveLength(2);
    expect(five).toHaveLength(5);
    expect(five.map((p) => p.name)).toEqual(['I0', 'I1', 'I2', 'I3', 'I4']);
    expect(def.measure({ inputCount: 5 }, style).h).toBeGreaterThan(def.measure({}, style).h);
  });

  it('NOT は入力1本に固定される', () => {
    const inputs = lookup('logic', 'not')!.ports({ inputCount: 4 }, style).filter((p) => p.direction === 'input');
    expect(inputs).toHaveLength(1);
  });

  it('IEEE Rectangular では限定記号を使う', () => {
    const def = lookup('logic', 'or')!;
    const rect = { ...style, logicStandard: 'ieee-rectangular' as const };
    const size = def.measure({}, rect);
    const svg = toSvgString(def.render({}, rect, { size, ports: def.ports({}, rect), style: rect }));
    expect(svg).toContain('≥1');
  });
});

// ---------------------------------------------------------------- §6.2 MUX

describe('MUX (仕様書 §6.2)', () => {
  const def = () => lookup('mux', 'selector')!;

  it('既定は 32×128 の細型', () => {
    const size = def().measure({}, style);
    expect(size.w).toBe(32);
    expect(size.h).toBe(128);
    expect(size.w / size.h).toBeLessThan(0.3);
  });

  it('0 / 1 / SEL / Y を持つ', () => {
    const ports = def().ports({}, style);
    expect(ports.map((p) => p.name)).toEqual(['I0', 'I1', 'SEL', 'Y']);

    const svg = renderToString(def());
    expect(svg).toContain('>0<');
    expect(svg).toContain('>1<');
    expect(svg).toContain('>SEL<');
    expect(svg).toContain('>Y<');
  });

  it('SEL は下辺にあり、role が select', () => {
    const sel = def().ports({}, style).find((p) => p.name === 'SEL')!;
    expect(sel.side).toBe('bottom');
    expect(sel.role).toBe('select');
    expect(sel.at.y).toBe(def().measure({}, style).h);
  });

  it('SEL に三角を付けない', () => {
    // 三角マーカーは閉じたパス。SEL 側には引かないので、本体台形以外の
    // 閉パスが増えていないことで確認する
    const node = tree(def());
    const closedPaths = collectPaths(node).filter((d) => /z/i.test(d));
    expect(closedPaths).toHaveLength(1); // 台形のみ
  });

  it('入力数を増やすと選択線幅が増える', () => {
    const four = def().ports({ inputCount: 4 }, style);
    expect(four.filter((p) => p.direction === 'input' && p.side === 'left')).toHaveLength(4);
    expect(four.find((p) => p.name === 'SEL')!.width).toBe(2);

    const eight = def().ports({ inputCount: 8 }, style);
    expect(eight.find((p) => p.name === 'SEL')!.width).toBe(3);
  });

  it('入力が増えても細型を保つ', () => {
    const size = def().measure({ inputCount: 8 }, style);
    expect(size.w).toBe(32);
    expect(size.h).toBeGreaterThan(128);
  });
});

function collectPaths(n: SvgNode): string[] {
  const out: string[] = [];
  if (n.tag === 'path' && typeof n.attrs?.['d'] === 'string') out.push(n.attrs['d']);
  for (const c of n.children ?? []) out.push(...collectPaths(c));
  return out;
}

// ---------------------------------------------------------------- §6.3 Comparator

describe('Comparator (仕様書 §6.3)', () => {
  const def = () => lookup('logic', 'cmp')!;

  it('上段 CMP を表示する', () => {
    expect(renderToString(def())).toContain('>CMP<');
  });

  it.each([
    ['eq', '='],
    ['ne', '≠'],
    ['lt', '<'],
    ['gt', '>'],
    ['le', '≤'],
    ['ge', '≥'],
  ])('operation=%s で %s を表示する', (op, symbol) => {
    const svg = renderToString(def(), { operation: op });
    expect(svg).toContain(`>${symbol === '<' ? '&lt;' : symbol === '>' ? '&gt;' : symbol}<`);
  });

  it('未知の演算は eq へ倒す', () => {
    expect(renderToString(def(), { operation: 'nonsense' })).toContain('>=<');
  });
});

// ---------------------------------------------------------------- §6.4 Register

describe('Register (仕様書 §6.4)', () => {
  it('N-bit Register / Pipeline Register の専用 variant を作っていない', () => {
    const variants = allDefs().map((d) => d.variant);
    for (const forbidden of ['register', 'nbit-register', 'pipeline-register', 'register-file']) {
      expect(variants, forbidden).not.toContain(forbidden);
    }
  });

  it('ビット幅は DFF の width で表す', () => {
    const def = lookup('ff', 'dff')!;
    expect(renderToString(def, { width: 32 })).toContain('32bit');
    // 1bit なら幅表記を付けない
    expect(renderToString(def, { width: 1 })).not.toContain('bit');
  });

  it('DFF の width がポート幅へ伝わる', () => {
    const ports = lookup('ff', 'dff')!.ports({ width: 32 }, style);
    expect(ports.find((p) => p.name === 'D')!.width).toBe(32);
    expect(ports.find((p) => p.name === 'Q')!.width).toBe(32);
    // クロックは常に1bit
    expect(ports.find((p) => p.name === 'CLK')!.width).toBe(1);
  });

  it('variant ごとに端子が増減する', () => {
    const names = (v: string) => lookup('ff', v)!.ports({}, style).map((p) => p.name);
    expect(names('dff')).toEqual(['D', 'CLK', 'Q']);
    expect(names('dff-reset')).toContain('RST');
    expect(names('dff-enable')).toContain('EN');
    expect(names('dff-reset-enable')).toEqual(expect.arrayContaining(['EN', 'RST']));
  });

  it('リセットは既定で Low active', () => {
    const rst = lookup('ff', 'dff-reset')!.ports({}, style).find((p) => p.name === 'RST')!;
    expect(rst.activeLevel).toBe('low');
    expect(rst.role).toBe('reset');
  });
});

// ---------------------------------------------------------------- §6.5 Memory

describe('Memory (仕様書 §6.5)', () => {
  it('SRAM 1P / 2P / ROM / FIFO が揃っている', () => {
    for (const v of ['sram1p', 'sram2p', 'rom', 'fifo']) {
      expect(lookup('memory', v), v).toBeDefined();
    }
  });

  it('SRAM 1P と 2P をポート構成で区別する', () => {
    const p1 = lookup('memory', 'sram1p')!.ports({}, style).map((p) => p.name);
    const p2 = lookup('memory', 'sram2p')!.ports({}, style).map((p) => p.name);

    expect(p1).toContain('CLK');
    expect(p1).not.toContain('CLKB');

    // 2P は A/B 2系統を持つのが 1P との違い
    expect(p2).toEqual(expect.arrayContaining(['CLKA', 'CLKB', 'AA', 'AB']));
    expect(p2.length).toBeGreaterThan(p1.length);
  });

  it('見た目でも 1P / 2P を書き分ける', () => {
    expect(renderToString(lookup('memory', 'sram1p')!)).toContain('>1P<');
    expect(renderToString(lookup('memory', 'sram2p')!)).toContain('>2P<');
  });

  it('depth からアドレス幅を導く', () => {
    const a = lookup('memory', 'sram1p')!.ports({ depth: 1024 }, style).find((p) => p.name === 'A')!;
    expect(a.width).toBe(10);
  });
});

// ---------------------------------------------------------------- §6.6 ICG

describe('ICG (仕様書 §6.6)', () => {
  const def = () => lookup('clock', 'icg')!;

  it('OR → Latch → AND の内部構造を表示する', () => {
    const svg = renderToString(def(), { displayMode: 'detailed' });
    expect(svg).toContain('>OR<');
    expect(svg).toContain('>Latch<');
    expect(svg).toContain('>AND<');
  });

  it('EN / TESTEN / CLK / GCLK を持つ', () => {
    expect(def().ports({}, style).map((p) => p.name)).toEqual(['EN', 'TESTEN', 'CLK', 'GCLK']);
  });

  it('TESTEN を表示する', () => {
    expect(renderToString(def())).toContain('>TESTEN<');
  });

  it('testEnable: false で TESTEN を落とす', () => {
    expect(def().ports({ testEnable: false }, style).map((p) => p.name)).not.toContain('TESTEN');
  });

  it('Low-level 制御バブルを持つ', () => {
    // Latch のゲート側バブル + CLK 分岐点
    expect(countTag(tree(def(), { displayMode: 'detailed' }), 'circle')).toBeGreaterThanOrEqual(2);
  });

  it('GCLK は role: clock の出力', () => {
    const gclk = def().ports({}, style).find((p) => p.name === 'GCLK')!;
    expect(gclk.direction).toBe('output');
    expect(gclk.role).toBe('clock');
  });

  // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §9: compact/standard/detailed が同じ
  // 描画にならないことと、モード間で意味契約 (port name/direction/role/width) が
  // 変わらないことを確かめる。
  describe('3表示モード (GAP_CLOSURE §9)', () => {
    it('省略時は standard で描画される', () => {
      const svg = renderToString(def(), {});
      expect(svg).toContain('>Latch<');
      expect(svg).not.toContain('>OR<');
    });

    it('compact は Latch/AND の内部構造を持たない (detailed/standard と区別できる)', () => {
      const svg = renderToString(def(), { displayMode: 'compact', testEnable: true });
      expect(svg).not.toContain('>Latch<');
      expect(svg).not.toContain('>AND<');
      expect(svg).not.toContain('>OR<');
      // TESTEN は略記 "TE" になる (port 名自体は変わらない)
      expect(svg).toContain('>TE<');
      expect(svg).not.toContain('>TESTEN<');
    });

    it('standard は Latch と AND を持つが OR は持たない (compact/detailed と区別できる)', () => {
      const svg = renderToString(def(), { displayMode: 'standard', testEnable: true });
      expect(svg).toContain('>Latch<');
      expect(svg).toContain('>AND<');
      expect(svg).not.toContain('>OR<');
      expect(svg).toContain('>TESTEN<');
    });

    it('detailed は OR/Latch/AND をすべて持つ (standard と区別できる)', () => {
      const svg = renderToString(def(), { displayMode: 'detailed', testEnable: true });
      expect(svg).toContain('>OR<');
      expect(svg).toContain('>Latch<');
      expect(svg).toContain('>AND<');
    });

    it('モードが変わっても port の name/direction/role/width は同じ', () => {
      const shape = (ports: ReturnType<SymbolDef['ports']>) =>
        ports.map((p) => ({ name: p.name, direction: p.direction, role: p.role, width: p.width }));
      const compact = shape(def().ports({ displayMode: 'compact' }, style));
      const standard = shape(def().ports({ displayMode: 'standard' }, style));
      const detailed = shape(def().ports({ displayMode: 'detailed' }, style));
      expect(compact).toEqual(standard);
      expect(standard).toEqual(detailed);
    });
  });
});

// ---------------------------------------------------------------- §6.7 CDC

describe('CDC (仕様書 §6.7)', () => {
  it('Synchronizer の段数が stages と一致する', () => {
    const def = lookup('cdc', 'synchronizer')!;

    // 各段は rect 1個。外枠を除いた個数が段数
    const stagesOf = (n: number) => countTag(tree(def, { stages: n }), 'rect') - 1;
    expect(stagesOf(2)).toBe(2);
    expect(stagesOf(3)).toBe(3);
    expect(stagesOf(4)).toBe(4);
  });

  it('段数に応じて横幅が伸びる', () => {
    const def = lookup('cdc', 'synchronizer')!;
    expect(def.measure({ stages: 3 }, style).w).toBeGreaterThan(def.measure({ stages: 2 }, style).w);
  });

  it('段数は 2 未満にならない', () => {
    const def = lookup('cdc', 'synchronizer')!;
    expect(countTag(tree(def, { stages: 1 }), 'rect') - 1).toBe(2);
  });

  it('見出しに段数を出す', () => {
    expect(renderToString(lookup('cdc', 'synchronizer')!, { stages: 3 })).toContain('3FF Synchronizer');
  });

  it('クロックドメインを表示する', () => {
    const svg = renderToString(lookup('cdc', 'synchronizer')!, {
      sourceClockDomain: 'clk_a',
      destinationClockDomain: 'clk_b',
    });
    expect(svg).toContain('clk_a → clk_b');
  });

  it('Gray 変換が両方向ある', () => {
    expect(renderToString(lookup('cdc', 'binary-gray')!)).toContain('B→G');
    expect(renderToString(lookup('cdc', 'gray-binary')!)).toContain('G→B');
  });

  it('Pulse Synchronizer が Toggle → 2FF Sync → Edge を持つ', () => {
    const svg = renderToString(lookup('cdc', 'pulse-sync')!);
    expect(svg).toContain('>Toggle<');
    expect(svg).toContain('>2FF Sync<');
    expect(svg).toContain('>Edge<');
  });
});

describe('Async FIFO (仕様書 §6.7)', () => {
  const def = () => lookup('cdc', 'async-fifo')!;

  it('左右の Clock Domain を表示する', () => {
    const svg = renderToString(def());
    expect(svg).toContain('Write Domain');
    expect(svg).toContain('Read Domain');
    // 境界の破線
    expect(svg).toContain('stroke-dasharray');
  });

  it('Write / Read 両側の端子を持つ', () => {
    const names = def().ports({}, style).map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining(['i_wclk', 'i_wr', 'i_wdata', 'o_wfull', 'i_rclk', 'i_rd', 'o_rdata', 'o_rempty']),
    );
  });

  it('Write 側の端子は左辺、Read 側は右辺に載る', () => {
    for (const p of def().ports({}, style)) {
      expect(p.side, p.name).toBe(p.name.includes('w') ? 'left' : 'right');
    }
  });

  it('collapsed / architecture / detailed で表示が変わる', () => {
    const collapsed = renderToString(def(), { presentation: 'collapsed' });
    const arch = renderToString(def(), { presentation: 'architecture' });

    expect(collapsed).toContain('>Async<');
    expect(collapsed).not.toContain('2-port SRAM');

    // Architecture は仕様書が列挙する要素を出す
    expect(arch).toContain('2-port SRAM');
    expect(arch).toContain('Write Addr');
    expect(arch).toContain('Read Addr');
    expect(arch).toContain('Full Logic');
    expect(arch).toContain('Empty Logic');
    expect(arch).toContain('B→G');
    expect(arch).toContain('2FF Sync');
  });

  it('detailed は architecture より要素が多い', () => {
    const arch = countTag(tree(def(), { presentation: 'architecture' }), 'rect');
    const detailed = countTag(tree(def(), { presentation: 'detailed' }), 'rect');
    expect(detailed).toBeGreaterThan(arch);
  });

  it('表示モードで外形サイズが変わる', () => {
    expect(def().measure({ presentation: 'architecture' }, style).w).toBeGreaterThan(
      def().measure({ presentation: 'collapsed' }, style).w,
    );
  });
});

// ---------------------------------------------------------------- §6.8 Edge Detector

describe('Edge Detector (仕様書 §6.8)', () => {
  it('論理式を明示する', () => {
    expect(renderToString(lookup('logic', 'rising-edge')!)).toContain('sig &amp; ~sig_d');
    expect(renderToString(lookup('logic', 'falling-edge')!)).toContain('~sig &amp; sig_d');
    expect(renderToString(lookup('logic', 'both-edge')!)).toContain('sig ^ sig_d');
  });

  it('Rising / Falling は DFF と AND の内部構造を持つ', () => {
    for (const v of ['rising-edge', 'falling-edge']) {
      const svg = renderToString(lookup('logic', v)!);
      expect(svg, v).toContain('>D<');
      expect(svg, v).toContain('>Q<');
      expect(svg, v).toContain('>AND<');
    }
  });

  it('Both は XOR を使う', () => {
    const svg = renderToString(lookup('logic', 'both-edge')!);
    expect(svg).toContain('>XOR<');
    expect(svg).not.toContain('>AND<');
  });

  it('反転バブルの位置が論理式と一致する', () => {
    // Rising は sig_d 側 (下入力)、Falling は sig 側 (上入力) を反転する。
    // ゲート入力の反転バブルは同じ x にあり、y で見分けられる。
    const bubbleYs = (v: string) =>
      collectCircles(tree(lookup('logic', v)!))
        .filter((c) => Math.abs(c.cx - 114) < 1)
        .map((c) => c.cy);

    const rising = bubbleYs('rising-edge');
    const falling = bubbleYs('falling-edge');

    expect(rising).toHaveLength(1);
    expect(falling).toHaveLength(1);
    // Rising のバブルは Falling のものより下 (遅延側入力)
    expect(rising[0]!).toBeGreaterThan(falling[0]!);
  });

  it('Both は反転バブルを持たない', () => {
    const bubbles = collectCircles(tree(lookup('logic', 'both-edge')!)).filter(
      (c) => Math.abs(c.cx - 114) < 1,
    );
    expect(bubbles).toHaveLength(0);
  });
});

function collectCircles(n: SvgNode): { cx: number; cy: number; r: number }[] {
  const out: { cx: number; cy: number; r: number }[] = [];
  if (n.tag === 'circle') {
    out.push({
      cx: Number(n.attrs?.['cx'] ?? 0),
      cy: Number(n.attrs?.['cy'] ?? 0),
      r: Number(n.attrs?.['r'] ?? 0),
    });
  }
  for (const c of n.children ?? []) out.push(...collectCircles(c));
  return out;
}

// ---------------------------------------------------------------- §6.9 Logic Cloud

describe('Logic Cloud (仕様書 §6.9)', () => {
  const def = () => lookup('logic', 'cloud')!;

  it('type: logic の既定になっている', () => {
    expect(lookup('logic')!.variant).toBe('default');
    expect(lookup('logic')!.title).toBe('Combinational Logic');
  });

  it('abstract / collapsed / expanded を持つ', () => {
    for (const m of ['abstract', 'collapsed', 'expanded']) {
      expect(() => renderToString(def(), { presentation: m })).not.toThrow();
    }
    // expanded は輪郭を破線にして中身へ譲る
    expect(renderToString(def(), { presentation: 'expanded' })).toContain('stroke-dasharray');
  });

  it('collapsed 時に隠した Symbol / Net の件数を出す', () => {
    const svg = renderToString(def(), {
      presentation: 'collapsed',
      hiddenSymbols: ['a', 'b', 'c'],
      hiddenNets: ['n1', 'n2'],
    });
    expect(svg).toContain('3 symbols · 2 nets');
  });

  it('入出力数を props で変えられる', () => {
    const ports = def().ports({ inputCount: 4, outputCount: 2 }, style);
    expect(ports.filter((p) => p.direction === 'input')).toHaveLength(4);
    expect(ports.filter((p) => p.direction === 'output')).toHaveLength(2);
  });
});

describe('Constant / literal source (仕様書 §6.7)', () => {
  it('numeric value, radix, width and driver port are semantic', () => {
    const instance = instantiate({ type: 'constant', variant: 'default', properties: { value: 3, width: 2, radix: 'hex' } }, style)!;
    expect(instance.ports).toMatchObject([{ name: 'Y', direction: 'output', side: 'right', width: 2 }]);
    expect(toSvgString(instance.node)).toContain("2'h3");
    expect(createPortProvider(style).portsOf({ id: 'k0', type: 'constant', variant: 'default', instanceName: 'k0', properties: { value: 3, width: 2 } })).toMatchObject([{ name: 'Y', direction: 'output', width: 2 }]);
  });
});

// ---------------------------------------------------------------- 構造系

describe('構造系シンボル', () => {
  it('region は接続点を持たない (表示専用領域)', () => {
    expect(lookup('region')!.ports({}, style)).toHaveLength(0);
  });

  it('region は塗りつぶし・透明度・枠線スタイルをプロパティから描画する', () => {
    const rendered = lookup('region')!.render({ label: 'Analog', fill: '#00aaff', opacity: 0.4, border: 'solid', color: '#123456', strokeWidth: 3 }, style, { size: { w: 240, h: 160 }, ports: [], style });
    const body = rendered.children?.[0];
    expect(body).toEqual(expect.objectContaining({ tag: 'rect' }));
    expect(body?.attrs).toEqual(expect.objectContaining({ fill: '#00aaff', 'fill-opacity': 0.4, stroke: '#123456', 'stroke-width': 3 }));
    expect(body?.attrs?.['stroke-dasharray']).toBeUndefined();
  });

  it('legend も接続点を持たない', () => {
    expect(lookup('legend')!.ports({}, style)).toHaveLength(0);
  });

  it('legend は entries から凡例を並べる', () => {
    const svg = renderToString(lookup('legend')!, {
      entries: [
        { label: 'Clock', color: '#f00' },
        { label: 'Reset', color: '#00f' },
      ],
    });
    expect(svg).toContain('>Clock<');
    expect(svg).toContain('>Reset<');
  });

  it('Junction は四方に接続点を持ち、どれも丸の内側に収まる', () => {
    const ports = lookup('junction')!.ports({ diameter: 6 }, style);
    expect(ports.map((p) => p.name)).toEqual(['L', 'R', 'T', 'B']);

    for (const p of ports) {
      // 直径6の丸なので、どの接続点も中心から3以内
      expect(Math.hypot(p.at.x - 3, p.at.y - 3), p.name).toBeLessThanOrEqual(3);
      expect(p.direction).toBe('inout');
    }
  });

  it('Subsystem / Generic Block を実装していない (仕様書 §2)', () => {
    const names = allDefs().map((d) => `${d.type}/${d.variant}`.toLowerCase());
    expect(names.some((n) => n.includes('subsystem'))).toBe(false);
    expect(names.some((n) => n.includes('generic-block'))).toBe(false);
  });
});

// ---------------------------------------------------------------- 実体化

describe('instantiate', () => {
  it('percent 指定でサイズとポートが等倍に拡大する', () => {
    const base = instantiate({ type: 'ff', variant: 'dff' }, style)!;
    const scaled = instantiate({ type: 'ff', variant: 'dff' }, style, {
      size: { mode: 'percent', scale: 120 },
    })!;

    expect(scaled.size.w).toBeCloseTo(base.size.w * 1.2);
    expect(scaled.size.h).toBeCloseTo(base.size.h * 1.2);

    const baseQ = base.ports.find((p) => p.name === 'Q')!;
    const scaledQ = scaled.ports.find((p) => p.name === 'Q')!;
    expect(scaledQ.at.x).toBeCloseTo(baseQ.at.x * 1.2);
    expect(scaledQ.at.y).toBeCloseTo(baseQ.at.y * 1.2);
  });

  it('拡大後もポートは外形の辺上に載る', () => {
    const s = instantiate({ type: 'ff', variant: 'dff' }, style, {
      size: { mode: 'percent', scale: 150 },
    })!;
    for (const p of s.ports) {
      if (p.side === 'right') expect(p.at.x).toBeCloseTo(s.size.w);
      if (p.side === 'left') expect(p.at.x).toBeCloseTo(0);
    }
  });

  it('aspectRatio: preserve は絶対指定でも比率を保つ', () => {
    const s = instantiate({ type: 'ff', variant: 'dff' }, style, {
      size: { mode: 'absolute', width: 128, height: 300 },
      aspectRatio: { mode: 'preserve' },
    })!;
    expect(s.scale.x).toBeCloseTo(s.scale.y);
  });

  it('aspectRatio: ignore は縦横を独立に伸ばす', () => {
    const s = instantiate({ type: 'ff', variant: 'dff' }, style, {
      size: { mode: 'absolute', width: 128, height: 300 },
      aspectRatio: { mode: 'ignore' },
    })!;
    expect(s.size.w).toBeCloseTo(128);
    expect(s.size.h).toBeCloseTo(300);
  });

  it('未知の variant は同じ type の既定へ倒す', () => {
    const fallback = instantiate({ type: 'ff', variant: 'nonexistent-xyz' }, style)!;
    expect(fallback.def.variant).toBe('default');
    expect(fallback.def.type).toBe('ff');
  });

  it('type 自体が未知なら解決しない', () => {
    expect(lookup('nonexistent-type-xyz', 'nope')).toBeUndefined();
    expect(instantiate({ type: 'nonexistent-type-xyz' as never }, style)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 意味モデルへの供給

describe('createPortProvider', () => {
  const provider = () => createPortProvider(style);

  it('既知の Symbol の Port を PortModel として返す', () => {
    const ports = provider().portsOf({
      id: 's', type: 'ff', variant: 'dff', instanceName: 'u', properties: { width: 32 },
    })!;
    expect(ports.map((p) => p.name)).toEqual(['D', 'CLK', 'Q']);
    expect(ports[0]!.source).toBe('symbol-library');
    expect(ports[0]!.width).toBe(32);
  });

  it('未知の Symbol には undefined を返し、端点検査を保留させる', () => {
    expect(
      provider().portsOf({ id: 's', type: 'nonexistent-xyz' as never, instanceName: 'u' }),
    ).toBeUndefined();
  });
});
