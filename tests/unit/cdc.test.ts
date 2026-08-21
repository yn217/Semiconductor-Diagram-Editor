/**
 * CDC Check の検証 (仕様書 §9)。
 *
 * ルールごとに、違反する回路と違反しない回路を対にして確かめる。
 * 「検出できる」だけでなく「誤検出しない」ことが同じくらい重要。
 */

import { describe, expect, it } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildSemanticModel } from '../../src/core/model/semantic';
import { runCdcCheck, resolveCdcOptions } from '../../src/core/checks/cdc';
import { classify } from '../../src/core/checks/graph';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { CircuitJson, DrawingJson, SymbolJson, NetJson } from '../../src/core/model/types';

registerBuiltinSymbols();

function circuit(symbols: SymbolJson[], nets: NetJson[], waivers?: unknown[]): CircuitJson {
  return {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: 'top',
    clockDomains: [
      { id: 'clk_a', clock: '$self.clk_a' },
      { id: 'clk_b', clock: '$self.clk_b' },
    ],
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [
          { name: 'clk_a', direction: 'input', width: 1, role: 'clock' },
          { name: 'clk_b', direction: 'input', width: 1, role: 'clock' },
          { name: 'din', direction: 'input', width: 1 },
          { name: 'dout', direction: 'output', width: 1 },
        ],
        symbols,
        nets,
      },
    ],
    ...(waivers ? { waivers: waivers as never } : {}),
  };
}

function check(c: CircuitJson, drawing?: DrawingJson) {
  const issues = new IssueCollector();
  const model = buildSemanticModel(c, issues, {
    portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
  });
  const result = runCdcCheck(model, drawing, issues);
  return { result, issues, codes: result.findings.map((f) => f.code) };
}

const ff = (name: string): SymbolJson => ({
  id: name,
  type: 'ff',
  variant: 'dff',
  instanceName: name,
});
const sync = (name: string, src = 'clk_a', dst = 'clk_b'): SymbolJson => ({
  id: name,
  type: 'cdc',
  variant: 'synchronizer',
  instanceName: name,
  properties: { stages: 2, sourceClockDomain: src, destinationClockDomain: dst },
});
const gate = (name: string): SymbolJson => ({
  id: name,
  type: 'logic',
  variant: 'and',
  instanceName: name,
});
const cloud = (name: string): SymbolJson => ({
  id: name,
  type: 'logic',
  variant: 'cloud',
  instanceName: name,
});

describe('Symbol の分類', () => {
  it('FF とエッジ検出器を順序素子とみなす', () => {
    expect(classify({ type: 'ff', variant: 'dff' } as never)).toBe('sequential');
    expect(classify({ type: 'logic', variant: 'rising-edge' } as never)).toBe('sequential');
  });

  it('ゲートと MUX を組合せ素子とみなす', () => {
    expect(classify({ type: 'logic', variant: 'and' } as never)).toBe('combinational');
    expect(classify({ type: 'mux', variant: 'selector' } as never)).toBe('combinational');
  });

  it('Logic Cloud を組合せ素子とみなす (保守的な扱い)', () => {
    expect(classify({ type: 'logic', variant: 'cloud' } as never)).toBe('combinational');
  });

  it('CDC 系を種類ごとに分ける', () => {
    expect(classify({ type: 'cdc', variant: 'synchronizer' } as never)).toBe('synchronizer');
    expect(classify({ type: 'cdc', variant: 'async-fifo' } as never)).toBe('async-fifo');
    expect(classify({ type: 'cdc', variant: 'binary-gray' } as never)).toBe('gray-converter');
  });
});

describe('Source FF → Synchronizer 初段の組合せ論理', () => {
  it('直結なら指摘しない', () => {
    const { codes } = check(
      circuit(
        [ff('u_src'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_sync.D'] },
          { name: 'nclk', role: 'clock', endpoints: ['$self.clk_a', 'u_src.CLK'] },
        ],
      ),
    );
    expect(codes).not.toContain('cdc-logic-before-synchronizer');
  });

  it('間にゲートがあれば Warning を出す', () => {
    const { result, codes } = check(
      circuit(
        [ff('u_src'), gate('u_and'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
        ],
      ),
    );

    expect(codes).toContain('cdc-logic-before-synchronizer');
    const f = result.findings.find((x) => x.code === 'cdc-logic-before-synchronizer')!;
    expect(f.severity).toBe('warning');
    expect(f.confidence).toBe('detected');
    expect(f.message).toContain('u_and');
  });

  it('Logic Cloud も組合せ論理として数える (仕様書 §9)', () => {
    const { result } = check(
      circuit(
        [ff('u_src'), cloud('u_cloud'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_cloud.I0'] },
          { name: 'n2', endpoints: ['u_cloud.O0', 'u_sync.D'] },
        ],
      ),
    );

    const f = result.findings.find((x) => x.code === 'cdc-logic-before-synchronizer');
    expect(f).toBeDefined();
    expect(f!.message).toContain('u_cloud');
  });

  it('severity を設定で変えられる', () => {
    const drawing: DrawingJson = {
      checks: {
        cdc: {
          enabled: true,
          combinationalLogicBetweenFlipFlops: { sourceToFirstStage: { severity: 'error' } },
        },
      },
    };
    const { result } = check(
      circuit(
        [ff('u_src'), gate('u_and'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
        ],
      ),
      drawing,
    );
    expect(result.findings.find((f) => f.code === 'cdc-logic-before-synchronizer')!.severity).toBe(
      'error',
    );
  });
});

describe('Synchronizer 段間の組合せ論理', () => {
  it('Sync を直列に繋いだだけなら指摘しない', () => {
    const { codes } = check(
      circuit(
        [sync('u_s1'), sync('u_s2')],
        [{ name: 'n1', endpoints: ['u_s1.Q', 'u_s2.D'] }],
      ),
    );
    expect(codes).not.toContain('cdc-logic-between-synchronizer-stages');
  });

  it('段間にゲートがあれば Error を出す', () => {
    const { result, codes } = check(
      circuit(
        [sync('u_s1'), gate('u_and'), sync('u_s2')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_s2.D'] },
        ],
      ),
    );

    expect(codes).toContain('cdc-logic-between-synchronizer-stages');
    const f = result.findings.find((x) => x.code === 'cdc-logic-between-synchronizer-stages')!;
    expect(f.severity).toBe('error');
    expect(f.confidence).toBe('detected');
  });

  it('間に FF が入れば別の経路として扱い、段間とはみなさない', () => {
    const { codes } = check(
      circuit(
        [sync('u_s1'), ff('u_mid'), sync('u_s2')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_mid.D'] },
          { name: 'n2', endpoints: ['u_mid.Q', 'u_s2.D'] },
        ],
      ),
    );
    expect(codes).not.toContain('cdc-logic-between-synchronizer-stages');
  });
});

describe('再収束 (仕様書 §9)', () => {
  it('別 Synchronizer の出力が合流したら Potential として報告する', () => {
    const { result, codes } = check(
      circuit(
        [sync('u_s1'), sync('u_s2'), gate('u_merge')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_merge.I0'] },
          { name: 'n2', endpoints: ['u_s2.Q', 'u_merge.I1'] },
        ],
      ),
    );

    expect(codes).toContain('cdc-reconvergence');
    const f = result.findings.find((x) => x.code === 'cdc-reconvergence')!;
    // 図の情報だけでは実害を断定できない
    expect(f.confidence).toBe('potential');
    expect(f.severity).toBe('warning');
  });

  it('合流しなければ報告しない', () => {
    const { codes } = check(
      circuit(
        [sync('u_s1'), sync('u_s2'), gate('u_a'), gate('u_b')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_a.I0'] },
          { name: 'n2', endpoints: ['u_s2.Q', 'u_b.I0'] },
        ],
      ),
    );
    expect(codes).not.toContain('cdc-reconvergence');
  });

  it('depth 0 相当 (無効化) では調べない', () => {
    const drawing: DrawingJson = {
      checks: { cdc: { enabled: true, reconvergence: { enabled: false } } },
    };
    const { codes } = check(
      circuit(
        [sync('u_s1'), sync('u_s2'), gate('u_merge')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_merge.I0'] },
          { name: 'n2', endpoints: ['u_s2.Q', 'u_merge.I1'] },
        ],
      ),
      drawing,
    );
    expect(codes).not.toContain('cdc-reconvergence');
  });

  it('既定の depth は 2、最大は 4 に丸める', () => {
    expect(resolveCdcOptions(undefined).reconvergence.maximumDepth).toBe(2);
    expect(
      resolveCdcOptions({ checks: { cdc: { reconvergence: { maximumDepth: 9 } } } })
        .reconvergence.maximumDepth,
    ).toBe(4);
    expect(
      resolveCdcOptions({ checks: { cdc: { reconvergence: { maximumDepth: 3 } } } })
        .reconvergence.maximumDepth,
    ).toBe(3);
  });
});

describe('Async FIFO / Gray (仕様書 §9)', () => {
  it('Clock Domain が明示された Async FIFO は問題にしない', () => {
    const { codes } = check(
      circuit(
        [
          {
            id: 'f1',
            type: 'cdc',
            variant: 'async-fifo',
            instanceName: 'u_fifo',
            properties: { writeClockDomain: 'clk_a', readClockDomain: 'clk_b' },
          },
        ],
        [],
      ),
    );
    expect(codes).not.toContain('cdc-async-fifo-domains-unclear');
  });

  it('Clock Domain 未指定なら情報として知らせる', () => {
    const { result } = check(
      circuit(
        [{ id: 'f1', type: 'cdc', variant: 'async-fifo', instanceName: 'u_fifo' }],
        [],
      ),
    );
    const f = result.findings.find((x) => x.code === 'cdc-async-fifo-domains-unclear')!;
    expect(f.severity).toBe('info');
    expect(f.confidence).toBe('potential');
  });

  it('Gray 符号化の後に論理があれば警告する', () => {
    const { codes } = check(
      circuit(
        [
          { id: 'g1', type: 'cdc', variant: 'binary-gray', instanceName: 'u_gray' },
          gate('u_and'),
          sync('u_sync'),
        ],
        [
          { name: 'n1', endpoints: ['u_gray.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
        ],
      ),
    );
    expect(codes).toContain('cdc-logic-after-gray-encode');
  });

  it('Gray 符号化から直接同期化すれば警告しない', () => {
    const { codes } = check(
      circuit(
        [
          { id: 'g1', type: 'cdc', variant: 'binary-gray', instanceName: 'u_gray' },
          sync('u_sync'),
        ],
        [{ name: 'n1', endpoints: ['u_gray.Q', 'u_sync.D'] }],
      ),
    );
    expect(codes).not.toContain('cdc-logic-after-gray-encode');
  });
});

describe('Waiver (仕様書 §9)', () => {
  const violating = (waivers?: unknown[]) =>
    circuit(
      [ff('u_src'), gate('u_and'), sync('u_sync')],
      [
        { name: 'n1', endpoints: ['u_src.Q', 'u_and.I0'] },
        { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
      ],
      waivers,
    );

  it('Path 一致で指摘を抑止する', () => {
    const { result, codes } = check(
      violating([
        { id: 'w1', path: ['u_src', 'u_and', 'u_sync'], reason: '静的な設定値のため' },
      ]),
    );

    expect(codes).not.toContain('cdc-logic-before-synchronizer');
    expect(result.waived).toBeGreaterThan(0);
  });

  it('from / to 指定でも抑止できる', () => {
    const { codes } = check(
      violating([{ id: 'w1', from: 'u_src', to: 'u_sync', reason: 'レビュー済み' }]),
    );
    expect(codes).not.toContain('cdc-logic-before-synchronizer');
  });

  it('理由の無い Waiver は効かない', () => {
    const { codes, issues } = check(violating([{ id: 'w1', path: ['u_src', 'u_sync'] }]));

    // 意味モデル構築時点で弾かれている
    expect(issues.has('waiver-missing-reason')).toBe(true);
    expect(codes).toContain('cdc-logic-before-synchronizer');
  });

  it('Path 限定でない Waiver は効かない', () => {
    const { codes, issues } = check(violating([{ id: 'w1', reason: '全部無視したい' }]));
    expect(issues.has('waiver-not-path-scoped')).toBe(true);
    expect(codes).toContain('cdc-logic-before-synchronizer');
  });

  it('無関係な Path の Waiver は効かない', () => {
    const { codes } = check(
      violating([{ id: 'w1', path: ['u_other', 'u_elsewhere'], reason: '別経路' }]),
    );
    expect(codes).toContain('cdc-logic-before-synchronizer');
  });

  it('code を限定した Waiver は他の指摘を消さない', () => {
    const { codes } = check(
      violating([
        { id: 'w1', path: ['u_src', 'u_sync'], code: 'cdc-reconvergence', reason: '別種' },
      ]),
    );
    expect(codes).toContain('cdc-logic-before-synchronizer');
  });
});

describe('Detected / Potential の区別 (仕様書 §9)', () => {
  it('報告メッセージに区別が現れる', () => {
    const { issues } = check(
      circuit(
        [sync('u_s1'), sync('u_s2'), gate('u_merge'), ff('u_src')],
        [
          { name: 'n1', endpoints: ['u_s1.Q', 'u_merge.I0'] },
          { name: 'n2', endpoints: ['u_s2.Q', 'u_merge.I1'] },
          { name: 'n3', endpoints: ['u_src.Q', 'u_s1.D'] },
        ],
      ),
    );

    const messages = issues.all().map((i) => i.message);
    expect(messages.some((m) => m.startsWith('[Potential]'))).toBe(true);
  });

  it('CDC の指摘は描画に影響しない', () => {
    const { issues } = check(
      circuit(
        [ff('u_src'), gate('u_and'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
        ],
      ),
    );

    for (const i of issues.all().filter((x) => x.code.startsWith('cdc-'))) {
      expect(i.action, i.code).toBe('none');
    }
  });
});

describe('検査の有効・無効', () => {
  it('enabled: false なら何も調べない', () => {
    const { result } = check(
      circuit(
        [ff('u_src'), gate('u_and'), sync('u_sync')],
        [
          { name: 'n1', endpoints: ['u_src.Q', 'u_and.I0'] },
          { name: 'n2', endpoints: ['u_and.Y', 'u_sync.D'] },
        ],
      ),
      { checks: { cdc: { enabled: false } } },
    );
    expect(result.findings).toHaveLength(0);
    expect(result.checked).toBe(0);
  });

  it('検査した Synchronizer の数を返す', () => {
    const { result } = check(circuit([sync('u_s1'), sync('u_s2')], []));
    expect(result.checked).toBe(2);
  });

  it('クロック経路を信号経路と混同しない', () => {
    // 全 FF が共通クロックにぶら下がるが、これは CDC 経路ではない
    const { codes } = check(
      circuit(
        [ff('u_a'), ff('u_b'), sync('u_sync')],
        [
          { name: 'nclk', role: 'clock', endpoints: ['$self.clk_a', 'u_a.CLK', 'u_b.CLK', 'u_sync.CLK'] },
        ],
      ),
    );
    expect(codes).toHaveLength(0);
  });
});
