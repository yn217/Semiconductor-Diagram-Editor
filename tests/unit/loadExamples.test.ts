/**
 * 同梱 examples/ を実際に読み込む結合テスト。
 * 読込順序・override 適用・意味モデル構築が一本で通ることを確かめる。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { Measure } from '../../src/core/model/types';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

const PROJECT = 'examples/project.json';

describe('examples/project.json の読み込み', () => {
  it('4ファイルすべてを解決し、エラーを出さない', async () => {
    const { resolved, model, issues } = await loadProject(PROJECT, read);

    const errors = issues.bySeverity('error');
    expect(errors, `予期しないエラー: ${JSON.stringify(errors, null, 2)}`).toHaveLength(0);

    expect(resolved.circuit.topModule).toBe('soc_top');
    expect(model.modules.has('soc_top')).toBe(true);
    expect(model.modules.has('cpu_core')).toBe(true);
  });

  it('user-overrides が module 単位で適用される', async () => {
    const { resolved } = await loadProject(PROJECT, read);
    const padding = resolved.drawing.moduleOverrides?.['cpu_core'] as
      | { contentPadding?: { left?: Measure } }
      | undefined;

    // user-overrides.json の値が drawing-defaults を上書きしている
    expect(padding?.contentPadding?.left).toEqual({ mode: 'fixed', value: 80, unit: 'pt' });
  });

  it('user-overrides が symbol 単位で適用される', async () => {
    const { resolved } = await loadProject(PROJECT, read);
    expect(resolved.drawing.symbolOverrides?.['ff-001']).toEqual({
      size: { mode: 'percent', scale: 120 },
      aspectRatio: { mode: 'preserve' },
    });
  });

  it('内蔵既定値は drawing-defaults に上書きされる', async () => {
    const { resolved } = await loadProject(PROJECT, read);
    // drawing-defaults.json は reset: "hidden" を指定している (内蔵既定は "full")
    expect(resolved.drawing.signalVisibility?.['reset']).toBe('hidden');
    // drawing-defaults が触れていない内蔵既定は残る
    expect(resolved.drawing.module?.overflow).toBe('expand-container');
    expect(resolved.drawing.symbols?.fills).toBeDefined();
  });

  it('drawing-defaults の layoutConstraints が読まれる', async () => {
    const { resolved } = await loadProject(PROJECT, read);
    const ids = (resolved.drawing.layoutConstraints ?? []).map((c) => c.id);
    expect(ids).toEqual(['ff_align', 'ff_spacing']);
  });

  it('Verdi 入力プロファイルが解決される (仕様書 §11)', async () => {
    const { resolved } = await loadProject(PROJECT, read);
    const kb = resolved.drawing.inputProfile?.keyboard ?? {};
    expect(kb['Shift+z']).toBe('view.zoomIn');
    expect(kb['z']).toBe('view.zoomOut');
    expect(resolved.drawing.inputProfile?.mouse?.['Ctrl+wheel']).toBe('view.dynamicZoom');
  });
});

describe('意味モデルの構築', () => {
  it('Module Instance の Port は参照先 Definition から解決される', async () => {
    const { model } = await loadProject(PROJECT, read);
    const top = model.modules.get('soc_top')!;
    const core = top.symbolsByInstanceName.get('u_core')!;

    expect(core.type).toBe('module');
    expect(core.moduleName).toBe('cpu_core');
    expect([...core.portsByName.keys()].sort()).toEqual(['CLK', 'DATA_IN', 'DATA_OUT']);
    expect(core.portsUnknown).toBe(false);
  });

  it('$self.portName が現在 Module の Port へ解決される', async () => {
    const { model } = await loadProject(PROJECT, read);
    const top = model.modules.get('soc_top')!;
    const result = top.nets.find((n) => n.name === 'result')!;

    const self = result.endpoints.find((e) => e.endpoint.instance === '$self')!;
    expect(self.target.kind).toBe('self-port');
    if (self.target.kind === 'self-port') {
      expect(self.target.port.name).toBe('data_out');
      expect(self.target.port.direction).toBe('output');
    }
  });

  it('instanceName.portName が Symbol の Port へ解決される', async () => {
    const { model } = await loadProject(PROJECT, read);
    const top = model.modules.get('soc_top')!;
    const result = top.nets.find((n) => n.name === 'result')!;

    const viaCore = result.endpoints.find((e) => e.endpoint.instance === 'u_core')!;
    expect(viaCore.target.kind).toBe('symbol-port');
    if (viaCore.target.kind === 'symbol-port') {
      expect(viaCore.target.port.name).toBe('DATA_OUT');
      expect(viaCore.target.port.width).toBe(32);
    }
  });

  it('Symbol ライブラリ未導入なら端点検査を保留する', async () => {
    const { model, issues } = await loadProject(PROJECT, read);
    const top = model.modules.get('soc_top')!;
    const sync = top.symbolsByInstanceName.get('u_valid_sync')!;

    // プロバイダを渡さない場合、Port 一覧は確定しない
    expect(sync.portsUnknown).toBe(true);
    expect(issues.has('symbol-ports-unknown')).toBe(true);

    // 保留であって破棄ではない。端点は残り、名前を保持している
    const clk = top.nets.find((n) => n.name === 'clk_a')!;
    const toSync = clk.endpoints.find((e) => e.endpoint.instance === 'u_valid_sync')!;
    expect(toSync.target.kind).toBe('unvalidated');
    expect(clk.dropped).toHaveLength(0);
  });

  it('Clock Domain の clock 端点を解析する', async () => {
    const { model } = await loadProject(PROJECT, read);
    expect(model.clockDomains.get('clk_a')?.clock).toMatchObject({
      instance: '$self',
      port: 'clk_a',
    });
  });

  it('循環参照は無い', async () => {
    const { model } = await loadProject(PROJECT, read);
    expect(model.cycles).toHaveLength(0);
  });

  it('Status 向けの件数が集計される (仕様書 §8)', async () => {
    const { issues } = await loadProject(PROJECT, read);
    const symbols = issues.countsOf('symbols');
    expect(symbols.attempted).toBe(6);
    expect(symbols.succeeded).toBe(6);
    expect(issues.summary()).toContain('symbols 6/6');
  });
});

describe('Symbol ライブラリを繋いだ状態', () => {
  const withLibrary = () => {
    registerBuiltinSymbols();
    return loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });
  };

  it('全 Symbol の Port が確定し、保留が無くなる', async () => {
    const { model, issues } = await withLibrary();

    for (const module of model.modules.values()) {
      for (const s of module.symbols) {
        expect(s.portsUnknown, `${module.name}.${s.instanceName}`).toBe(false);
      }
    }
    expect(issues.has('symbol-ports-unknown')).toBe(false);
  });

  it('全端点が実体へ解決され、除外が発生しない', async () => {
    const { model, issues } = await withLibrary();

    for (const module of model.modules.values()) {
      for (const net of module.nets) {
        expect(net.dropped, `${module.name}.${net.name}`).toHaveLength(0);
        for (const e of net.endpoints) {
          // 保留 (unvalidated) が残っていないこと
          expect(e.target.kind, `${net.name}: ${e.endpoint.raw}`).not.toBe('unvalidated');
        }
      }
    }

    expect(issues.bySeverity('error')).toHaveLength(0);
    expect(issues.all(), JSON.stringify(issues.all(), null, 2)).toHaveLength(0);
  });

  it('ライブラリ由来の Port にビット幅と role が付く', async () => {
    const { model } = await withLibrary();
    const core = model.modules.get('cpu_core')!;

    const ff = core.symbolsByInstanceName.get('u_ff0')!;
    // circuit.json は properties.width = 32 を指定している
    expect(ff.portsByName.get('D')!.width).toBe(32);
    expect(ff.portsByName.get('CLK')!.role).toBe('clock');
    expect(ff.portsByName.get('D')!.source).toBe('symbol-library');

    const mux = core.symbolsByInstanceName.get('u_mux0')!;
    expect(mux.portsByName.get('SEL')!.role).toBe('select');
    expect(mux.portsByName.get('Y')!.width).toBe(32);
  });

  it('ICG の GCLK が Net の端点として解決される', async () => {
    const { model } = await withLibrary();
    const top = model.modules.get('soc_top')!;
    const gclk = top.nets.find((n) => n.name === 'gclk')!;

    const fromIcg = gclk.endpoints.find((e) => e.endpoint.instance === 'u_icg')!;
    expect(fromIcg.target.kind).toBe('symbol-port');
    if (fromIcg.target.kind === 'symbol-port') {
      expect(fromIcg.target.port.name).toBe('GCLK');
      expect(fromIcg.target.port.direction).toBe('output');
    }
  });

  it('存在しない Port を指す端点は除外される', async () => {
    registerBuiltinSymbols();
    const broken: FileReader = async (p) => {
      const text = await read(p);
      // u_ff0.Q を、DFF に存在しない端子へ書き換える
      return p.endsWith('circuit.json') ? text.replace('"u_ff0.Q"', '"u_ff0.NOSUCH"') : text;
    };

    const { model, issues } = await loadProject(PROJECT, broken, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });

    const dout = model.modules.get('cpu_core')!.nets.find((n) => n.name === 'dout')!;
    expect(dout.dropped).toHaveLength(1);
    expect(dout.dropped[0]!.code).toBe('endpoint-unknown-port');
    // 候補として実在の端子名を挙げる
    expect(dout.dropped[0]!.message).toContain('Q');
    // 残りの端点は生きている
    expect(dout.endpoints).toHaveLength(1);
    expect(issues.has('endpoint-unknown-port')).toBe(true);
  });
});

describe('読み込み失敗時の扱い (仕様書 §8)', () => {
  it('circuit が読めなければ last-valid へフォールバックする', async () => {
    const lastValid = await loadProject(PROJECT, read);

    const broken: FileReader = async (p) => {
      if (p.endsWith('circuit.json')) throw new Error('ENOENT');
      return read(p);
    };
    const result = await loadProject(PROJECT, broken, { lastValid });

    expect(result.usedFallback).toBe(true);
    expect(result.model.modules.has('soc_top')).toBe(true);
    expect(result.issues.has('used-last-valid')).toBe(true);
  });

  it('last-valid が無ければ空ドキュメントを返し、例外は投げない', async () => {
    const broken: FileReader = async () => {
      throw new Error('ENOENT');
    };
    const result = await loadProject(PROJECT, broken);
    expect(result.usedFallback).toBe(false);
    expect(result.model.modules.size).toBe(0);
    expect(result.issues.bySeverity('error').length).toBeGreaterThan(0);
  });

  it('user-overrides が壊れていても他の層は生きる', async () => {
    const broken: FileReader = async (p) => {
      if (p.endsWith('user-overrides.json')) return '{ これは壊れている';
      return read(p);
    };
    const { model, resolved } = await loadProject(PROJECT, broken);

    expect(model.modules.has('soc_top')).toBe(true);
    // 壊れた override は適用されないが、defaults は生きている
    expect(resolved.drawing.signalVisibility?.['reset']).toBe('hidden');
  });
});
