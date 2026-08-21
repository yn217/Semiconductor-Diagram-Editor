/**
 * ドキュメント状態の検証。
 *
 * JSON エディタと Canvas の双方向同期は、実体としては
 * 「レイヤを書き換えて解決し直す」ことに尽きる。ここを押さえれば
 * どちらの入口から編集しても同じ経路を通ることが保証できる。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';

import { useDocumentStore } from '../../src/state/documentStore';
import { renameInstance } from '../../src/core/io/rename';
import type { FileReader } from '../../src/core/document/load';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson } from '../../src/core/model/types';
import type { DiagramLayout } from '../../src/core/layout/types';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

const store = () => useDocumentStore.getState();

beforeEach(async () => {
  useDocumentStore.setState({
    layers: {
      project: undefined,
      circuit: undefined,
      drawingDefaults: undefined,
      overrides: { format: 'semiconductor-user-overrides', version: '1.0' },
    },
    loaded: undefined,
    lastValid: undefined,
    transient: {},
    history: { past: [], future: [] },
    lastAction: undefined,
  });
  store().setPortProvider(createPortProvider(DEFAULT_SYMBOL_STYLE));
  await store().open('examples/project.json', read);
});

describe('読み込み', () => {
  it('レイヤと解決結果が揃う', () => {
    const s = store();
    expect(s.loaded?.model.topModule).toBe('soc_top');
    expect(s.layers.circuit).toBeDefined();
    expect(s.layers.drawingDefaults).toBeDefined();
    // 読み込み直後は履歴が空
    expect(s.canUndo()).toBe(false);
  });
});

describe('override レイヤの編集 (仕様書 §3.2)', () => {
  it('編集が解決結果へ反映される', () => {
    store().edit('余白を変更', (o) => ({
      ...o,
      drawing: { moduleOverrides: { cpu_core: { contentPadding: { left: { mode: 'fixed', value: 200 } } } } },
    }));

    const padding = store().loaded!.resolved.drawing.moduleOverrides?.['cpu_core'] as
      | { contentPadding?: { left?: { value?: number } } }
      | undefined;
    expect(padding?.contentPadding?.left?.value).toBe(200);
  });

  it('元の circuit レイヤは汚れない', () => {
    const before = JSON.stringify(store().layers.circuit);
    store().edit('表示設定', (o) => ({ ...o, drawing: { junctions: { show: false } } }));
    expect(JSON.stringify(store().layers.circuit)).toBe(before);
  });

  it('Undo で編集前に戻る', () => {
    store().edit('表示設定', (o) => ({ ...o, drawing: { junctions: { show: false } } }));
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(false);

    store().undo();
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(true);
    expect(store().lastAction).toContain('元に戻す');
  });

  it('Redo でやり直せる', () => {
    store().edit('表示設定', (o) => ({ ...o, drawing: { junctions: { show: false } } }));
    store().undo();
    store().redo();
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(false);
  });

  it('同じ値なら履歴を積まない', () => {
    const before = store().history.past.length;
    store().edit('何もしない', (o) => o);
    expect(store().history.past.length).toBe(before);
  });
});

describe('circuit レイヤの編集 (JSON エディタ経由)', () => {
  it('JSON を差し替えると図の元データが変わる', () => {
    store().editCircuit('JSON 編集', (c) => ({
      ...c,
      moduleDefinitions: c.moduleDefinitions.filter((m) => m.moduleName !== 'cpu_core'),
    }));

    const model = store().loaded!.model;
    expect(model.modules.has('cpu_core')).toBe(false);
    // 参照が切れた Instance は Placeholder になる (§8)
    const core = model.modules.get('soc_top')!.symbolsByInstanceName.get('u_core')!;
    expect(core.placeholder).toMatchObject({ kind: 'missing-module' });
  });

  it('circuit の編集も Undo できる', () => {
    store().editCircuit('JSON 編集', (c) => ({ ...c, topModule: 'cpu_core' }));
    expect(store().loaded!.model.topModule).toBe('cpu_core');

    store().undo();
    expect(store().loaded!.model.topModule).toBe('soc_top');
  });

  it('drawing の編集も Undo できる', () => {
    store().editDrawing('JSON 編集', (d) => ({ ...d, junctions: { show: false } }));
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(false);

    store().undo();
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(true);
  });

  it('circuit と overrides の編集を混ぜても順に戻せる', () => {
    store().editCircuit('A', (c) => ({ ...c, topModule: 'cpu_core' }));
    store().edit('B', (o) => ({ ...o, drawing: { junctions: { show: false } } }));

    store().undo();
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(true);
    expect(store().loaded!.model.topModule).toBe('cpu_core');

    store().undo();
    expect(store().loaded!.model.topModule).toBe('soc_top');
    expect(store().canUndo()).toBe(false);
  });
});

describe('rename を通した編集', () => {
  it('rename の結果が図へ反映され、Undo で戻る', () => {
    store().editCircuit('Instance rename', (c) => {
      const r = renameInstance(c as CircuitJson, 'cpu_core', 'u_ff0', 'u_pipeline');
      return r.problems.length === 0 ? r.circuit : c;
    });

    const core = store().loaded!.model.modules.get('cpu_core')!;
    expect(core.symbolsByInstanceName.has('u_pipeline')).toBe(true);
    // 接続も追随している
    for (const net of core.nets) expect(net.dropped, net.name).toHaveLength(0);

    store().undo();
    expect(store().loaded!.model.modules.get('cpu_core')!.symbolsByInstanceName.has('u_ff0')).toBe(
      true,
    );
  });
});

describe('layout-only history (Reroute)', () => {
  it('Reroute snapshot participates in Undo/Redo without changing document layers', async () => {
    const before = { root: {}, flat: [], size: { w: 100, h: 100 } } as unknown as DiagramLayout;
    const after = { root: {}, flat: [], size: { w: 120, h: 100 } } as unknown as DiagramLayout;
    const circuitBefore = JSON.stringify(store().layers.circuit);

    store().recordLayoutHistory('配線再計算', before, after);
    expect(store().layoutSnapshot).toBe(after);
    expect(store().history.past.at(-1)?.layoutBefore).toBe(before);

    await store().undo();
    expect(store().layoutSnapshot).toBe(before);
    expect(JSON.stringify(store().layers.circuit)).toBe(circuitBefore);

    await store().redo();
    expect(store().layoutSnapshot).toBe(after);
    expect(JSON.stringify(store().layers.circuit)).toBe(circuitBefore);
  });

  it('Reroute後の通常編集でもUndo/Redoが同じlayout snapshotを維持する', () => {
    const before = { root: {}, flat: [], size: { w: 100, h: 100 } } as unknown as DiagramLayout;
    const rerouted = { root: {}, flat: [], size: { w: 140, h: 100 } } as unknown as DiagramLayout;

    store().recordLayoutHistory('配線再計算', before, rerouted);
    store().edit('表示設定', (overrides) => ({
      ...overrides,
      drawing: { junctions: { show: false } },
    }));

    expect(store().layoutSnapshot).toEqual(rerouted);
    store().undo();
    expect(store().layoutSnapshot).toEqual(rerouted);
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(true);

    store().redo();
    expect(store().layoutSnapshot).toEqual(rerouted);
    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(false);
  });

  it('回路編集は古い派生layoutを保持せず、Undo時に編集前snapshotを復元する', async () => {
    const before = { root: {}, flat: [], size: { w: 100, h: 100 } } as unknown as DiagramLayout;
    const rerouted = { root: {}, flat: [], size: { w: 140, h: 100 } } as unknown as DiagramLayout;
    store().recordLayoutHistory('配線再計算', before, rerouted);

    store().editCircuit('Junction 移動', (circuit) => ({ ...circuit }));
    expect(store().layoutSnapshot).toBeUndefined();

    await store().undo();
    expect(store().layoutSnapshot).toEqual(rerouted);
    await store().redo();
    expect(store().layoutSnapshot).toBeUndefined();
  });
});

describe('GUI 一時状態', () => {
  it('transient は履歴に残らない', () => {
    const before = store().history.past.length;
    store().setTransient({ drawing: { junctions: { show: false } } });

    expect(store().loaded!.resolved.drawing.junctions?.show).toBe(false);
    // 一時状態なので Undo の対象にならない
    expect(store().history.past.length).toBe(before);
  });

  it('transient は保存対象レイヤを汚さない', () => {
    store().setTransient({ drawing: { junctions: { show: false } } });
    expect(store().layers.overrides.drawing).toBeUndefined();
  });
});
