/**
 * RenderScene 生成テスト。
 *
 * buildRenderScene() が LayoutNode ツリーを正しく SymbolGeometry へ変換することを検証。
 * 計算なし（既存フィールドの読み取りのみ）という不変性を確かめる。
 *
 * @see R2_VERTICAL_SLICE_DESIGN.md §4, §10
 * @see tests/unit/layout.test.ts (テスト構造の参考)
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { buildRenderScene, symbolGeometryOf } from '../../src/core/layout/renderScene';
import { flatten, type DiagramLayout } from '../../src/core/layout/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { getRoutingCoverage } from '../../src/core/routing/orthogonal';
import type { DrawingJson } from '../../src/core/model/types';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const PROJECT = 'examples/project.json';

async function buildLayout(drawingPatch?: Partial<DrawingJson>): Promise<DiagramLayout> {
  const loaded = await loadProject(PROJECT, read, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const drawing = { ...loaded.resolved.drawing, ...drawingPatch };
  const layout = layoutDiagram(loaded.model, drawing, loaded.issues);
  return layout!;
}

describe('buildRenderScene', () => {
  describe('全体構造', () => {
    it('layout をパースしてエラーなく RenderScene を生成できる', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      expect(scene).toBeDefined();
      expect(scene.symbols).toBeInstanceOf(Array);
      expect(scene.symbols.length).toBeGreaterThan(0);
    });

    it('RenderScene.symbols の個数が LayoutNode の個数と一致する', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      // flatten() は深さ優先で全ノードを集める。buildRenderScene も同じ順序で集めるべき
      expect(scene.symbols.length).toBe(flatNodes.length);
    });

    it('各 SymbolGeometry が対応する LayoutNode の情報を持つ', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      // 深さ優先の順序で一致していることを確かめる
      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geometry = scene.symbols[i]!;

        // bounds は node.rect と同じオブジェクト参照（再計算なし）
        expect(geometry.bounds).toBe(node.rect);
        // ports の個数が一致
        expect(geometry.ports.length).toBe(node.ports.size);
      }
    });

    // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.5 移行完了条件「DiagramView から
    // LayoutNode.instance.node を直接描画する処理を禁止する」に対応するテスト。
    it('renderNode は node.instance.node と同一参照 (再計算・複製なし)', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geometry = scene.symbols[i]!;

        if (node.instance) {
          // leaf symbol: instance を持つノードは renderNode が同一参照
          expect(geometry.renderNode).toBe(node.instance.node);
        } else {
          // module-expanded ノードは instance を持たないため renderNode は undefined
          // (展開Moduleの中身は Renderer が children を再帰描画する)
          expect(geometry.renderNode).toBeUndefined();
        }
      }
    });
  });

  describe('座標精度（計算なし）', () => {
    it('各 SymbolGeometry.bounds は対応ノードの rect と値が一致する', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        // 参照が同じかどうか（複製なし）
        expect(geom.bounds).toBe(node.rect);

        // 値としても一致（念のため）
        expect(geom.bounds.x).toBe(node.rect.x);
        expect(geom.bounds.y).toBe(node.rect.y);
        expect(geom.bounds.w).toBe(node.rect.w);
        expect(geom.bounds.h).toBe(node.rect.h);
      }
    });

    it('各 SymbolGeometry.ports[].at は対応 PortPlacement.outer と値が一致する', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        // node.ports (Map) の値と geom.ports (array) が対応するか
        const portEntries = Array.from(node.ports.entries());
        for (let p = 0; p < portEntries.length; p++) {
          const [portName, placement] = portEntries[p]!;
          const pin = geom.ports.find((x) => x.name === portName);

          expect(pin).toBeDefined();
          expect(pin!.at).toEqual(placement.outer);
        }
      }
    });
  });

  describe('ポート情報の変換', () => {
    it('各ポート名が正しく変換される', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        const nodePortNames = new Set(node.ports.keys());
        const geomPortNames = new Set(geom.ports.map((p) => p.name));

        expect(geomPortNames).toEqual(nodePortNames);
      }
    });

    it('ポートの side/role が保持される', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        for (const placement of node.ports.values()) {
          const pin = geom.ports.find((p) => p.name === placement.port.name);
          expect(pin).toBeDefined();
          expect(pin!.side).toBe(placement.side);
          expect(pin!.role).toBe(placement.port.role);
        }
      }
    });

    it('normal フィールドがあれば通す（Haiku A との統合後）', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        for (const placement of node.ports.values()) {
          const pin = geom.ports.find((p) => p.name === placement.port.name);
          if (placement.normal !== undefined) {
            expect(pin!.normal).toEqual(placement.normal);
          } else {
            // 現時点では normal は undefined
            expect(pin!.normal).toBeUndefined();
          }
        }
      }
    });

    it('minimumLead フィールドがあれば通す', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        for (const placement of node.ports.values()) {
          const pin = geom.ports.find((p) => p.name === placement.port.name);
          if (placement.minimumLead !== undefined) {
            expect(pin!.minimumLead).toBe(placement.minimumLead);
          } else {
            expect(pin!.minimumLead).toBeUndefined();
          }
        }
      }
    });
  });

  describe('Pure function 性', () => {
    it('同じ layout に対して呼ぶたび結果が deep equal である', async () => {
      const layout = await buildLayout();

      const scene1 = buildRenderScene(layout);
      const scene2 = buildRenderScene(layout);

      // 型・内容が一致
      expect(scene1.symbols.length).toBe(scene2.symbols.length);

      for (let i = 0; i < scene1.symbols.length; i++) {
        const g1 = scene1.symbols[i]!;
        const g2 = scene2.symbols[i]!;

        // bounds は同じ参照（LayoutNode が不変なので）
        expect(g1.bounds).toBe(g2.bounds);

        // ports は異なる配列だが内容が同じ
        expect(g1.ports).not.toBe(g2.ports);
        expect(g1.ports).toEqual(g2.ports);

        // その他フィールド
        expect(g1.fixedSize).toBe(g2.fixedSize);
        expect(g1.routingGeometryVersion).toBe(g2.routingGeometryVersion);
      }
    });

    it('異なる layout オブジェクトなら異なる RenderScene を返す', async () => {
      const layout1 = await buildLayout();
      const layout2 = await buildLayout();

      // 同じ SOURCE から読んでいるが、layout オブジェクト自体は別
      const scene1 = buildRenderScene(layout1);
      const scene2 = buildRenderScene(layout2);

      // 内容は同じだが、symbols 配列は異なるインスタンス
      expect(scene1.symbols).not.toBe(scene2.symbols);
      expect(scene1.symbols).toEqual(scene2.symbols);
    });
  });

  describe('デフォルト値', () => {
    it('routingGeometryVersion はシンボル定義に基づいて決まる', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);
      const { ROUTING_V2_SYMBOL_TYPES } = await import('../../src/core/symbols/registry');

      // R5 時点：ROUTING_V2_SYMBOL_TYPES に含まれる型は v2（ff は dff 系 variant のみ）、
      // module/legend/region 等は v1 のまま。
      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;

        if (node.symbol.type === 'ff') {
          const variant = node.symbol.variant ?? 'default';
          if (variant.startsWith('dff')) {
            expect(geom.routingGeometryVersion).toBe(2);
          } else {
            expect(geom.routingGeometryVersion).toBe(1);
          }
        } else if (ROUTING_V2_SYMBOL_TYPES.has(node.symbol.type)) {
          expect(geom.routingGeometryVersion).toBe(2);
        } else {
          // module/legend/region 等、電気的シンボルではないものは v1
          expect(geom.routingGeometryVersion).toBe(1);
        }
      }
    });

    // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.1/§5.2 (PR-1): geometry() を実装した
    // 記号 (MUX/DFF系/CDC系/Logic Cloud) は実形状を、未実装の記号は bounds を
    // 表す 'rect' フォールバックを返す。どちらの場合も配列が入り、undefined にはならない。
    it('visualOutline/selectionBounds/hitGeometry は常に埋まる (未実装記号は bounds フォールバック)', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      for (const geom of scene.symbols) {
        expect(geom.visualOutline).toBeInstanceOf(Array);
        expect(geom.visualOutline!.length).toBeGreaterThan(0);
        expect(geom.hitGeometry).toBeInstanceOf(Array);
        expect(geom.hitGeometry!.length).toBeGreaterThan(0);
        expect(geom.selectionBounds).toBeDefined();
      }
    });

    it('MUX/DFF/Logic Cloud は bounds フォールバックの単一 rect ではなく実形状を返す', async () => {
      const layout = await buildLayout();
      const flatNodes = flatten(layout.root);
      const scene = buildRenderScene(layout);

      for (let i = 0; i < flatNodes.length; i++) {
        const node = flatNodes[i]!;
        const geom = scene.symbols[i]!;
        const isBoundsFallback =
          geom.visualOutline!.length === 1 &&
          geom.visualOutline![0]!.kind === 'rect' &&
          (geom.visualOutline![0] as { kind: 'rect'; rect: typeof node.rect }).rect.w === node.rect.w &&
          (geom.visualOutline![0] as { kind: 'rect'; rect: typeof node.rect }).rect.h === node.rect.h;

        if (node.symbol.type === 'mux' || node.symbol.type === 'logic') {
          expect(isBoundsFallback, `${node.id} (${node.symbol.type}/${node.symbol.variant})`).toBe(false);
        }
        if (node.symbol.type === 'ff' && (node.symbol.variant ?? '').startsWith('dff')) {
          expect(isBoundsFallback, `${node.id} (${node.symbol.type}/${node.symbol.variant})`).toBe(false);
        }
      }
    });

    it('R7: v2 symbol は routingKeepout を持ち、v1 symbol は持たない', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      for (const geom of scene.symbols) {
        if (geom.routingGeometryVersion === 2) {
          expect(geom.routingKeepout).toBeDefined();
          // keepout は bounds を全周マージン分だけ拡張したもの
          expect(geom.routingKeepout!.x).toBeLessThan(geom.bounds.x);
          expect(geom.routingKeepout!.y).toBeLessThan(geom.bounds.y);
          expect(geom.routingKeepout!.w).toBeGreaterThan(geom.bounds.w);
          expect(geom.routingKeepout!.h).toBeGreaterThan(geom.bounds.h);
        } else {
          expect(geom.routingKeepout).toBeUndefined();
        }
      }
    });
  });

  describe('nets（R4 で追加）', () => {
    it('RenderScene.nets が階層内すべての LayoutEdge を含む（allEdges と同数）', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      const { allEdges } = await import('../../src/core/layout/types');
      const edges = allEdges(layout.root);

      expect(scene.nets.length).toBe(edges.length);
      expect(scene.nets.length).toBeGreaterThan(0);
    });

    it('NetRouteGeometry は対応する LayoutEdge の paths/junctions/visible を再計算せずコピーする', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      const { allEdges } = await import('../../src/core/layout/types');
      const edges = allEdges(layout.root);

      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i]!;
        const net = scene.nets[i]!;
        expect(net.netName).toBe(edge.net.name);
        // paths は同一参照（再計算なし）
        expect(net.paths).toBe(edge.paths);
        expect(net.junctions).toBe(edge.junctions);
        expect(net.visible).toBe(edge.visible);
      }
    });

    it('mux_to_ff net（MUX.Y -> DFF.D）が RenderScene.nets に含まれる', async () => {
      const layout = await buildLayout();
      const scene = buildRenderScene(layout);

      const muxToFf = scene.nets.find((n) => n.netName === 'mux_to_ff');
      expect(muxToFf).toBeDefined();
      expect(muxToFf!.paths.length).toBeGreaterThan(0);
    });
  });
});

describe('symbolGeometryOf', () => {
  it('単一ノードを SymbolGeometry に変換する', async () => {
    const layout = await buildLayout();
    const node = flatten(layout.root)[0]!; // root ノード

    const geom = symbolGeometryOf(node);

    expect(geom.bounds).toBe(node.rect);
    expect(geom.ports.length).toBe(node.ports.size);
  });

  it('ネストされた子ノードでも正しく変換される', async () => {
    const layout = await buildLayout();
    const allNodes = flatten(layout.root);

    for (const node of allNodes) {
      const geom = symbolGeometryOf(node);

      expect(geom.bounds).toBe(node.rect);
      expect(geom.ports.length).toBe(node.ports.size);

      // ports の個数が合えば、内容も合致しているはず
      for (const placement of node.ports.values()) {
        const pin = geom.ports.find((p) => p.name === placement.port.name);
        expect(pin).toBeDefined();
      }
    }
  });

  // GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.1/§6 (Codexレビュー P0-1): 以前は
  // fixedSize が常に false 固定だった。Canvas/Inspector/Ribbon/MCP resize_entity
  // と同じ isResizableSymbolType() 判定を使うようになったことを確かめる。
  it('fixedSize は isResizableSymbolType と一致する (module だけ resizable)', async () => {
    const layout = await buildLayout();
    for (const node of flatten(layout.root)) {
      const geom = symbolGeometryOf(node);
      expect(geom.fixedSize, `${node.id} (${node.symbol.type})`).toBe(node.symbol.type !== 'module');
    }
  });
});

// GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.5 (RTE-3): Router v2 適用率の集計が
// 実際の layoutDiagram() パスで正しく積み上がることを確かめる。
describe('getRoutingCoverage (RTE-3)', () => {
  it('layoutDiagram() 1回ごとに集計がリセットされ、branch数の合計が一致する', async () => {
    await buildLayout();
    const first = getRoutingCoverage();
    expect(first.totalBranches).toBeGreaterThan(0);
    expect(first.totalBranches).toBe(first.v2Branches + first.v1Branches + first.mixedBranches);

    // 2回目の呼び出しでも「前回の続きに積み上がる」のではなく、同じ値へ戻る
    // (蓄積ではなく、直近1回のレイアウトを表すことの確認)。
    await buildLayout();
    const second = getRoutingCoverage();
    expect(second).toEqual(first);
  });

  it('soc_top サンプルは v2 移行済み Symbol (MUX/DFF 等) を含み、v2Branches > 0', async () => {
    await buildLayout();
    const coverage = getRoutingCoverage();
    expect(coverage.v2Branches).toBeGreaterThan(0);
  });
});
