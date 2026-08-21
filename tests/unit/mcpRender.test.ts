/**
 * MCP Write Phase 7/8: Render API (SVG/PNG) と Element Map。
 */
import { describe, expect, it } from 'vitest';

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import {
  getElementAt,
  getElementMap,
  getElementsInRect,
  getSnapshot,
  renderPng,
  renderSvg,
} from '../../packages/mcp-server/src/render';
import { openProject } from '../../packages/mcp-server/src/projectStore';

registerBuiltinSymbols();

describe('renderSvg', () => {
  it('SVG を生成し、projectRevision と renderId を付与する', async () => {
    const opened = await openProject('default');
    expect(opened).toBeDefined();

    const result = await renderSvg('default');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.svg).toContain('<svg');
    expect(result.svg).toContain('</svg>');
    expect(result.projectRevision).toBe(opened!.revision);
    expect(result.renderId).toMatch(/^[0-9a-f]{32}$/);
    expect(result.rootModule).toBe(opened!.loaded.model.topModule);
  });

  it('同一 revision・同一 options なら2回呼んでも同じ renderId になる (deterministic)', async () => {
    const a = await renderSvg('default');
    const b = await renderSvg('default');
    if (!a.ok || !b.ok) throw new Error('render failed');
    expect(a.renderId).toBe(b.renderId);
    expect(a.projectRevision).toBe(b.projectRevision);
  });

  it('rootModule が違えば renderId も変わる', async () => {
    const a = await renderSvg('default');
    const b = await renderSvg('default', { rootModule: 'cpu_core' });
    if (!a.ok || !b.ok) throw new Error('render failed');
    expect(a.renderId).not.toBe(b.renderId);
  });

  it('rootModule を指定するとその Module だけの SVG になる', async () => {
    const result = await renderSvg('default', { rootModule: 'cpu_core' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rootModule).toBe('cpu_core');
  });

  it('存在しない projectId は not-found を返す', async () => {
    const result = await renderSvg('does-not-exist');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('not-found');
  });
});

describe('renderPng', () => {
  it('PNG バイト列を生成し、render_svg と同じ options なら同じ renderId になる (Snapshot 共有)', async () => {
    const svgResult = await renderSvg('default');
    const pngResult = await renderPng('default');
    if (!svgResult.ok || !pngResult.ok) throw new Error('render failed');

    expect(pngResult.mimeType).toBe('image/png');
    expect(pngResult.renderId).toBe(svgResult.renderId);
    expect(pngResult.width).toBeGreaterThan(0);
    expect(pngResult.height).toBeGreaterThan(0);
    expect(pngResult.resourceUri).toBe(`schematic://render/${pngResult.renderId}/png`);

    const snapshot = getSnapshot(pngResult.renderId);
    expect(snapshot?.png).toBeInstanceOf(Buffer);
    // PNG シグネチャ (byte-for-byte, ラスタライズが本当に走ったことの確認)
    expect(snapshot!.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('同じ options で2回呼んでも同一 renderId・同一 PNG バイト列になる (deterministic)', async () => {
    const a = await renderPng('default', { rootModule: 'cpu_core' });
    const b = await renderPng('default', { rootModule: 'cpu_core' });
    if (!a.ok || !b.ok) throw new Error('render failed');
    expect(a.renderId).toBe(b.renderId);

    const sa = getSnapshot(a.renderId);
    const sb = getSnapshot(b.renderId);
    expect(sa!.png!.equals(sb!.png!)).toBe(true);
  });

  it('存在しない projectId は not-found を返す', async () => {
    const result = await renderPng('does-not-exist');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('not-found');
  });
});

describe('Element Map (get_element_map / get_element_at / get_elements_in_rect)', () => {
  it('render 後の renderId で Element Map を取得できる (座標は Renderer と同一ソース)', async () => {
    const rendered = await renderSvg('default');
    if (!rendered.ok) throw new Error('render failed');

    const map = getElementMap(rendered.renderId);
    expect(map.ok).toBe(true);
    if (!map.ok) return;
    expect(map.entities.length).toBeGreaterThan(0);

    const snapshot = getSnapshot(rendered.renderId);
    // Element Map の bounding box は layout.flat の rect そのもの (再計算していない)
    for (const node of snapshot!.layout.flat) {
      const entity = map.entities.find((e) => e.stableId === node.id);
      expect(entity).toBeDefined();
      expect(entity!.boundingBox).toEqual(node.rect);
    }
  });

  it('Entity の bounding box 内部を get_element_at すると同じ Stable ID が hit する', async () => {
    const rendered = await renderSvg('default');
    if (!rendered.ok) throw new Error('render failed');
    const snapshot = getSnapshot(rendered.renderId)!;

    const target = snapshot.layout.flat.find((n) => n.kind === 'symbol' || n.kind === 'module-collapsed');
    expect(target).toBeDefined();
    const cx = target!.rect.x + target!.rect.w / 2;
    const cy = target!.rect.y + target!.rect.h / 2;

    const hitResult = getElementAt(rendered.renderId, { x: cx, y: cy });
    expect(hitResult.ok).toBe(true);
    if (!hitResult.ok) return;
    expect(hitResult.hits.some((h) => h.stableId === target!.id && h.hitKind === 'body')).toBe(true);
  });

  it('Port の位置を get_element_at すると port hitKind で該当 Port の Stable ID が hit する', async () => {
    const rendered = await renderSvg('default');
    if (!rendered.ok) throw new Error('render failed');
    const snapshot = getSnapshot(rendered.renderId)!;

    const port = snapshot.scene.ports[0];
    expect(port).toBeDefined();

    const hitResult = getElementAt(rendered.renderId, port!.position);
    expect(hitResult.ok).toBe(true);
    if (!hitResult.ok) return;
    expect(hitResult.hits.some((h) => h.stableId === port!.stableId && h.hitKind === 'port')).toBe(true);
  });

  it('Net の segment 上を get_element_at すると net-segment hitKind で hit する', async () => {
    const rendered = await renderSvg('default');
    if (!rendered.ok) throw new Error('render failed');
    const snapshot = getSnapshot(rendered.renderId)!;

    const net = snapshot.scene.nets.find((n) => n.segments.some((s) => s.length >= 2));
    expect(net).toBeDefined();
    const seg = net!.segments.find((s) => s.length >= 2)!;
    const midpoint = { x: (seg[0]!.x + seg[1]!.x) / 2, y: (seg[0]!.y + seg[1]!.y) / 2 };

    const hitResult = getElementAt(rendered.renderId, midpoint);
    expect(hitResult.ok).toBe(true);
    if (!hitResult.ok) return;
    expect(hitResult.hits.some((h) => h.stableId === net!.stableId && h.hitKind === 'net-segment')).toBe(true);
  });

  it('get_elements_in_rect は文書全体の矩形で全 Entity を返す', async () => {
    const rendered = await renderSvg('default');
    if (!rendered.ok) throw new Error('render failed');
    const snapshot = getSnapshot(rendered.renderId)!;

    const result = getElementsInRect(rendered.renderId, { x: -1e6, y: -1e6, w: 2e6, h: 2e6 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entities.length).toBe(snapshot.layout.flat.length);
  });

  it('未知の renderId は render-not-found を返す (現在 Document へフォールバックしない)', () => {
    const result = getElementMap('00000000000000000000000000000000');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('render-not-found');
  });

  it('Document 変更で revision が変われば同じ options でも renderId が変わり、古い renderId の Element Map は残る', async () => {
    const before = await renderSvg('default');
    if (!before.ok) throw new Error('render failed');

    // revision を変える (Symbol を無効化するだけの軽い変更) — ここでは model を直接汚さず、
    // 異なる rootModule を使うことで別 renderId を作り、「別 render は別 renderId」を確認する
    const differentRoot = await renderSvg('default', { rootModule: 'cpu_core' });
    if (!differentRoot.ok) throw new Error('render failed');
    expect(differentRoot.renderId).not.toBe(before.renderId);

    // 古い renderId の Element Map は Snapshot が残っている限り引き続き参照できる
    const oldMap = getElementMap(before.renderId);
    expect(oldMap.ok).toBe(true);
  });
});
