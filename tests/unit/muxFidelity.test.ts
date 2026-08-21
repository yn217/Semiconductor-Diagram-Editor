/**
 * MUX Symbol Shape Fidelity (承認済み仕様との数値一致)。
 * Screenshot比較だけでなく Path と Port anchor を数値で比較する (指示: Acceptance #10)。
 */
import { describe, expect, it } from 'vitest';
import { registerBuiltinSymbols, resetBuiltinSymbols } from '../../src/core/symbols/defs';
import { instantiate, lookup } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { muxShapePath } from '../../src/core/symbols/geometry';
import { exportSvg } from '../../src/core/io/svgExport';
import { resolveLayoutSettings } from '../../src/core/layout/settings';
import type { DiagramLayout, LayoutNode } from '../../src/core/layout/types';

resetBuiltinSymbols();
registerBuiltinSymbols();

const EXPECTED_BODY_PATH = 'M0 0 L32 16 L32 112 L0 128 Z';

describe('MUX Symbol Shape Fidelity', () => {
  it('既定サイズは 32×128', () => {
    const def = lookup('mux', 'default')!;
    const size = def.measure({}, DEFAULT_SYMBOL_STYLE);
    expect(size).toEqual({ w: 32, h: 128 });
  });

  it('Body Path が承認済み仕様と数値一致する', () => {
    expect(muxShapePath(32, 128, 16)).toBe(EXPECTED_BODY_PATH);
  });

  it('Port anchor が承認済み仕様と数値一致する (I0/I1/Y/SEL)', () => {
    const def = lookup('mux', 'default')!;
    const anchors = def.ports({}, DEFAULT_SYMBOL_STYLE);
    const byName = new Map(anchors.map((a) => [a.name, a.at]));
    expect(byName.get('I0')).toEqual({ x: 0, y: 32 });
    expect(byName.get('I1')).toEqual({ x: 0, y: 96 });
    expect(byName.get('Y')).toEqual({ x: 32, y: 64 });
    expect(byName.get('SEL')).toEqual({ x: 16, y: 128 });
  });

  it('SEL に三角/矢羽根マーカーを描画しない (path/polygon 以外の閉形状要素が無い)', () => {
    const def = lookup('mux', 'default')!;
    const props = {};
    const anchors = def.ports(props, DEFAULT_SYMBOL_STYLE);
    const node = def.render(props, DEFAULT_SYMBOL_STYLE, {
      size: def.measure(props, DEFAULT_SYMBOL_STYLE),
      ports: anchors,
      style: DEFAULT_SYMBOL_STYLE,
    });
    const tags = collectTags(node);
    expect(tags.has('polygon')).toBe(false);
    expect(tags.has('marker')).toBe(false);
  });

  it('Catalog (instantiate) と Export (exportSvg) が同じ Body Path 文字列を出す', () => {
    const inst = instantiate({ type: 'mux', variant: 'default', properties: {} });
    expect(inst).toBeDefined();
    const catalogPath = findFirstPathD(inst!.node);
    expect(catalogPath).toBe(EXPECTED_BODY_PATH);

    const node: LayoutNode = {
      id: 'u_mux0',
      instanceName: 'u_mux0',
      kind: 'symbol',
      symbol: {
        id: 'u_mux0',
        type: 'mux',
        variant: 'default',
        instanceName: 'u_mux0',
        properties: {},
        ports: [],
        portsByName: new Map(),
        presentation: {},
        enabled: true,
        portsUnknown: false,
      },
      rect: { x: 0, y: 0, w: inst!.size.w, h: inst!.size.h },
      depth: 0,
      instance: inst,
      ports: new Map(),
      children: [],
      edges: [],
      headerHeight: 0,
    };
    const layout: DiagramLayout = { root: node, size: { w: node.rect.w, h: node.rect.h }, flat: [node] };
    const svg = exportSvg(layout, resolveLayoutSettings(undefined));
    expect(svg).toContain(EXPECTED_BODY_PATH.replace(/ /g, ' '));
  });

  it('サイズ変更 (inputCount 増) 後も I0/I1 の anchor が正規化式 (i+0.5)/n から再計算される', () => {
    const def = lookup('mux', 'default')!;
    const props = { inputCount: 4 };
    const size = def.measure(props, DEFAULT_SYMBOL_STYLE);
    const anchors = def.ports(props, DEFAULT_SYMBOL_STYLE);
    const byName = new Map(anchors.map((a) => [a.name, a.at]));
    expect(byName.get('I0')).toEqual({ x: 0, y: (size.h * 0.5) / 4 });
    expect(byName.get('I3')).toEqual({ x: 0, y: (size.h * 3.5) / 4 });
  });
});

function collectTags(node: unknown, out = new Set<string>()): Set<string> {
  if (!node || typeof node !== 'object') return out;
  const n = node as { tag?: string; children?: unknown[] };
  if (n.tag) out.add(n.tag);
  for (const c of n.children ?? []) collectTags(c, out);
  return out;
}

function findFirstPathD(node: unknown): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const n = node as { tag?: string; attrs?: Record<string, unknown>; children?: unknown[] };
  if (n.tag === 'path' && typeof n.attrs?.['d'] === 'string') return n.attrs['d'];
  for (const c of n.children ?? []) {
    const found = findFirstPathD(c);
    if (found) return found;
  }
  return undefined;
}
