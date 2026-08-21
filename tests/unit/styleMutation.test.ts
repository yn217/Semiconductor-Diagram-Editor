/**
 * MCP Write Phase 11 §11.3: Semantic Style/Layout Mutation (isomorphic core)。
 * GUI と MCP が共有する `updateStyle`/`updateLayout` そのものの単体テスト
 * (Node/fs に依存しないことを確認する — draftStore.ts の統合テストとは別に、
 * ここではフレームワーク非依存の純粋関数として検証する)。
 */
import { describe, expect, it } from 'vitest';
import { updateLayout, updateStyle } from '../../src/core/document/styleMutation';
import { parseStylesheet } from '../../src/core/style/parser';

describe('updateStyle', () => {
  it('既存 Rule に無い property を追加する', () => {
    const result = updateStyle('symbol {\n  stroke: #333333;\n}\n', [
      { selector: 'symbol', declarations: { fill: '#ffffff' } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toContain('stroke: #333333;');
    expect(result.text).toContain('fill: #ffffff;');
  });

  it('既存 Rule にある property を上書きする', () => {
    const result = updateStyle('symbol {\n  stroke: #333333;\n}\n', [
      { selector: 'symbol', declarations: { stroke: '#ff0000' } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toContain('stroke: #ff0000;');
    expect(result.text).not.toContain('#333333');
  });

  it('一致する Rule が無ければ新規 Rule を追加する', () => {
    const result = updateStyle('', [{ selector: 'symbol[type="ff"]', declarations: { stroke: '#111111' } }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toContain('symbol[type="ff"]');
    expect(result.text).toContain('stroke: #111111;');
  });

  it('不正な selector は ok:false を返す', () => {
    const result = updateStyle('', [{ selector: '###invalid###', declarations: { stroke: '#111111' } }]);
    expect(result.ok).toBe(false);
  });

  it('複数 op を1回で適用できる (Multi-selection の共通 Style 適用と同じ形)', () => {
    const result = updateStyle('', [
      { selector: '#u_a', declarations: { fill: '#eeeeee' } },
      { selector: '#u_b', declarations: { fill: '#eeeeee' } },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toContain('#u_a');
    expect(result.text).toContain('#u_b');
  });

  describe('remove-rule', () => {
    it('selector に完全一致する Rule を削除する', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n\nnet {\n  stroke-width: 2;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-rule', selector: 'symbol' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('symbol');
      expect(result.text).toContain('net');
      expect(result.text).toContain('stroke-width: 2;');
    });

    it('存在しない selector の remove-rule は安全に無視される', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-rule', selector: 'net' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('symbol');
    });

    it('複数の Rule があるとき特定の Rule だけ削除できる', () => {
      const baseText = 'symbol[type="ff"] {\n  fill: red;\n}\n\nsymbol[type="gg"] {\n  fill: blue;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-rule', selector: 'symbol[type="ff"]' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('symbol[type="ff"]');
      expect(result.text).toContain('symbol[type="gg"]');
      expect(result.text).toContain('fill: blue;');
    });
  });

  describe('remove-declaration', () => {
    it('Rule 内の特定 property だけ削除する', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n  fill: #ffffff;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-declaration', selector: 'symbol', property: 'stroke' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('stroke');
      expect(result.text).toContain('fill: #ffffff;');
    });

    it('最後の property を削除すると Rule ごと削除される', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-declaration', selector: 'symbol', property: 'stroke' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('symbol');
      expect(result.text).not.toContain('stroke');
    });

    it('複数 declaration があるとき特定の property だけ削除', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n  fill: #ffffff;\n  stroke-width: 2;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-declaration', selector: 'symbol', property: 'fill' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('stroke: #333333;');
      expect(result.text).not.toContain('fill');
      expect(result.text).toContain('stroke-width: 2;');
    });

    it('存在しない property を削除しようとしても安全に無視される', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-declaration', selector: 'symbol', property: 'fill' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('stroke: #333333;');
    });

    it('存在しない selector の property を削除しようとしても安全に無視される', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const result = updateStyle(baseText, [{ op: 'remove-declaration', selector: 'net', property: 'stroke' }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('symbol');
      expect(result.text).toContain('stroke: #333333;');
    });
  });

  describe('replace-stylesheet', () => {
    it('全体を置き換える（semantic 置換）', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n\nnet {\n  stroke-width: 2;\n}\n';
      // 新しい stylesheet は 1つの rule だけ
      const newSheet = parseStylesheet('module {\n  fill: yellow;\n}\n');
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // 古い rules は消える
      expect(result.text).not.toContain('symbol');
      expect(result.text).not.toContain('net');
      // 新しい rule が入る
      expect(result.text).toContain('module');
      expect(result.text).toContain('fill: yellow;');
    });

    it('replace-stylesheet は複数 rules を含める', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const newSheet = parseStylesheet('module {\n  fill: yellow;\n}\n\nnet {\n  stroke: red;\n}\n');
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('symbol');
      expect(result.text).toContain('module');
      expect(result.text).toContain('net');
    });

    it('replace-stylesheet は rule order を保つ', () => {
      const baseText = '';
      const newSheet = parseStylesheet('symbol {\n  x: 1;\n}\n\nnet {\n  y: 2;\n}\n\njunction {\n  z: 3;\n}\n');
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // Verify all 3 rules are present in the output
      expect(result.text).toContain('symbol');
      expect(result.text).toContain('net');
      expect(result.text).toContain('junction');
      expect(result.text).toContain('x: 1;');
      expect(result.text).toContain('y: 2;');
      expect(result.text).toContain('z: 3;');
      // Check order by finding positions
      const symbolIdx = result.text.indexOf('symbol');
      const netIdx = result.text.indexOf('net');
      const junctionIdx = result.text.indexOf('junction');
      expect(symbolIdx).toBeLessThan(netIdx);
      expect(netIdx).toBeLessThan(junctionIdx);
    });

    it('@constraint を削除する（削除されたものは含まない）', () => {
      const baseText = '@constraint WIDTH_MIN {\n  min-width: 100;\n}\n\n@constraint HEIGHT_MIN {\n  min-height: 50;\n}\n';
      const newSheet = parseStylesheet('@constraint WIDTH_MIN {\n  min-width: 100;\n}\n');
      // 新しい sheet には HEIGHT_MIN が含まれていない
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // WIDTH_MIN は保持される
      expect(result.text).toContain('@constraint WIDTH_MIN');
      expect(result.text).toContain('min-width: 100;');
      // HEIGHT_MIN は削除される
      expect(result.text).not.toContain('HEIGHT_MIN');
      expect(result.text).not.toContain('min-height: 50;');
    });

    it('@constraint と rules の両方を含める', () => {
      const baseText = '';
      const newSheet = parseStylesheet('symbol {\n  fill: blue;\n}\n\n@constraint LAYOUT_FIT {\n  layout-mode: fit-content;\n}\n');
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('symbol');
      expect(result.text).toContain('fill: blue;');
      expect(result.text).toContain('@constraint LAYOUT_FIT');
      expect(result.text).toContain('layout-mode: fit-content;');
    });

    it('rule と @constraint の順序を保つ', () => {
      const baseText = '';
      const newSheet = parseStylesheet('symbol {\n  a: 1;\n}\n\n@constraint C1 {\n  b: 2;\n}\n\nnet {\n  c: 3;\n}\n\n@constraint C2 {\n  d: 4;\n}\n');
      const result = updateStyle(baseText, [{ op: 'replace-stylesheet', rules: newSheet.rules, atConstraints: newSheet.atConstraints }]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // すべてが present
      expect(result.text).toContain('symbol');
      expect(result.text).toContain('a: 1;');
      expect(result.text).toContain('@constraint C1');
      expect(result.text).toContain('b: 2;');
      expect(result.text).toContain('net');
      expect(result.text).toContain('c: 3;');
      expect(result.text).toContain('@constraint C2');
      expect(result.text).toContain('d: 4;');
      // 順序を確認
      const symbolIdx = result.text.indexOf('symbol');
      const c1Idx = result.text.indexOf('@constraint C1');
      const netIdx = result.text.indexOf('net');
      const c2Idx = result.text.indexOf('@constraint C2');
      expect(symbolIdx).toBeLessThan(c1Idx);
      expect(c1Idx).toBeLessThan(netIdx);
      expect(netIdx).toBeLessThan(c2Idx);
    });
  });

  describe('mixed add/remove operations', () => {
    it('add と remove を混在させられる', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n}\n';
      const result = updateStyle(baseText, [
        { op: 'remove-declaration', selector: 'symbol', property: 'stroke' },
        { selector: 'net', declarations: { stroke: '#ff0000' } },
      ]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).not.toContain('symbol'); // deleted when empty
      expect(result.text).toContain('net');
      expect(result.text).toContain('stroke: #ff0000;');
    });

    it('add/remove/update を全部混在させられる', () => {
      const baseText = 'symbol {\n  stroke: #333333;\n  fill: #ffffff;\n}\n\nnet {\n  stroke-width: 2;\n}\n';
      const result = updateStyle(baseText, [
        { op: 'remove-declaration', selector: 'symbol', property: 'fill' },
        { selector: 'symbol', declarations: { stroke: '#ff0000' } }, // update
        { op: 'remove-rule', selector: 'net' },
        { selector: 'junction', declarations: { radius: '5' } }, // add
      ]);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.text).toContain('symbol');
      expect(result.text).toContain('stroke: #ff0000;');
      expect(result.text).not.toContain('fill');
      expect(result.text).not.toContain('net');
      expect(result.text).toContain('junction');
      expect(result.text).toContain('radius: 5;');
    });
  });
});

describe('updateLayout', () => {
  it('set-port-placement でModule境界Portの座標をlayout.jsonへ保存する', () => {
    const out = updateLayout({ portPlacements: { 'child.IN': { x: 10, y: 20 } } }, [
      { op: 'set-port-placement', portRef: 'child.IN', x: 120, y: 240 },
    ]);
    expect(out.portPlacements).toEqual({ 'child.IN': { x: 120, y: 240 } });
  });

  it('set-net-label-anchor でNetラベルをlayout.jsonへ保存する', () => {
    const out = updateLayout({}, [
      { op: 'set-net-label-anchor', netId: 'data', labelId: 'auto-label-data', x: 80, y: 120 },
    ]);
    expect(out.netLabels).toEqual([{ id: 'auto-label-data', netId: 'data', anchor: { x: 80, y: 120 } }]);
  });

  it('move で新規 Entity の position を設定する', () => {
    const out = updateLayout({ symbols: {} }, [{ op: 'move', entityId: 'ff-001', x: 10, y: 20 }]);
    expect((out.symbols as Record<string, unknown>)['ff-001']).toEqual({ position: { x: 10, y: 20 } });
  });

  it('resize で既存 Entity の position を保ったまま size を追加する', () => {
    const base = { symbols: { 'ff-001': { position: { x: 5, y: 5 } } } };
    const out = updateLayout(base, [{ op: 'resize', entityId: 'ff-001', width: 40, height: 20 }]);
    expect((out.symbols as Record<string, unknown>)['ff-001']).toEqual({
      position: { x: 5, y: 5 },
      size: { width: 40, height: 20 },
    });
  });

  it('base を破壊しない', () => {
    const base = { symbols: { 'ff-001': { position: { x: 1, y: 1 } } } };
    updateLayout(base, [{ op: 'move', entityId: 'ff-001', x: 99, y: 99 }]);
    expect((base.symbols as Record<string, unknown>)['ff-001']).toEqual({ position: { x: 1, y: 1 } });
  });

  it('set-net-waypoints で新規 Net の waypoints を設定する (Route/Bend/Via 直接編集の実体)', () => {
    const out = updateLayout({ symbols: {} }, [
      { op: 'set-net-waypoints', netName: 'clk', waypoints: [{ x: 10, y: 10 }, { x: 20, y: 30 }] },
    ]);
    expect((out.nets as Record<string, unknown>)['clk']).toEqual({
      waypoints: [{ x: 10, y: 10 }, { x: 20, y: 30 }],
    });
  });

  it('set-net-waypoints は既存 Net の routeMode を保ったまま waypoints だけ差し替える', () => {
    const base = { nets: { clk: { routeMode: 'manual', waypoints: [{ x: 1, y: 1 }] } } };
    const out = updateLayout(base, [{ op: 'set-net-waypoints', netName: 'clk', waypoints: [{ x: 9, y: 9 }] }]);
    expect((out.nets as Record<string, unknown>)['clk']).toEqual({ routeMode: 'manual', waypoints: [{ x: 9, y: 9 }] });
  });

  it('move/resize と set-net-waypoints を1回で混在適用できる', () => {
    const out = updateLayout({}, [
      { op: 'move', entityId: 'ff-001', x: 1, y: 2 },
      { op: 'set-net-waypoints', netName: 'clk', waypoints: [{ x: 5, y: 5 }] },
    ]);
    expect((out.symbols as Record<string, unknown>)['ff-001']).toEqual({ position: { x: 1, y: 2 } });
    expect((out.nets as Record<string, unknown>)['clk']).toEqual({ waypoints: [{ x: 5, y: 5 }] });
  });
});
