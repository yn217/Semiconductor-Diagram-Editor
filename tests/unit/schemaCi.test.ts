/**
 * 指示A フェーズ1「CI検証テスト」。
 * 全 examples/*.json に対し: (1)JSON parse (2)Schema validation (3)ID重複検出
 * (4)Module参照解決 (5)Endpoint参照解決 (6)Constraint対象解決 (7)Symbol Port解決
 * (8)循環Module参照検出、の8項目を実行する。
 *
 * `06-best-effort-errors` だけは意図的エラーサンプルとして扱い、
 * 期待する Problem Code と件数を Golden Test で比較する
 * (`loadExamples.test.ts` の既存パターンを踏襲)。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadProject as loadProjectRaw, type FileReader, type LoadOptions } from '../../src/core/document/load';
import type { CircuitJson } from '../../src/core/model/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { layoutDiagram } from '../../src/core/layout/layout';

registerBuiltinSymbols();
const PORT_PROVIDER_OPTIONS: LoadOptions = { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) };

const REPO_ROOT = path.resolve(__dirname, '../..');

const fsReader: FileReader = async (p) => readFile(path.join(REPO_ROOT, p), 'utf-8');

function loadProject(projectPath: string, read: FileReader) {
  return loadProjectRaw(projectPath, read, PORT_PROVIDER_OPTIONS);
}

/**
 * Constraint 対象解決 (§7) は Semantic Model 構築時ではなく Layout 適用時
 * (`layoutDiagram`) にしか走らないため、その issue も同じ IssueCollector へ集める。
 */
async function loadAndLayout(projectPath: string) {
  const loaded = await loadProject(projectPath, fsReader);
  layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues, {});
  return loaded;
}

const NORMAL_PROJECT = 'examples/project.json';
const ERROR_PROJECT = 'examples/06-best-effort-errors/project.json';

async function readCircuitDirectly(circuitPath: string): Promise<CircuitJson> {
  const text = await readFile(path.join(REPO_ROOT, circuitPath), 'utf-8');
  return JSON.parse(text) as CircuitJson;
}

function findDuplicateIds(circuit: CircuitJson): string[] {
  const seen = new Map<string, number>();
  for (const mod of circuit.moduleDefinitions ?? []) {
    for (const s of mod.symbols ?? []) {
      seen.set(s.id, (seen.get(s.id) ?? 0) + 1);
    }
  }
  return [...seen.entries()].filter(([, n]) => n > 1).map(([id]) => id);
}

describe('Schema CI: examples/project.json (正常サンプル)', () => {
  it('(1)(2) JSON parse + Schema validation でエラーが無い', async () => {
    const loaded = await loadProject(NORMAL_PROJECT, fsReader);
    expect(loaded.issues.has('json-parse-failed')).toBe(false);
    expect(loaded.issues.bySeverity('error')).toHaveLength(0);
  });

  it('(3) ID重複が無い', async () => {
    const circuit = await readCircuitDirectly('examples/circuit.json');
    expect(findDuplicateIds(circuit)).toEqual([]);
  });

  it('(4)(8) Module参照解決・循環Module参照が無い', async () => {
    const loaded = await loadProject(NORMAL_PROJECT, fsReader);
    expect(loaded.issues.has('cyclic-hierarchy')).toBe(false);
    expect(loaded.issues.has('unknown-generator')).toBe(false);
  });

  it('(5) Endpoint参照解決でエラーが無い', async () => {
    const loaded = await loadProject(NORMAL_PROJECT, fsReader);
    expect(loaded.issues.has('endpoint-unknown-port')).toBe(false);
    expect(loaded.issues.has('endpoint-unknown-instance')).toBe(false);
    expect(loaded.issues.has('endpoint-unknown-self-port')).toBe(false);
  });

  it('(6) Constraint対象解決でエラーが無い', async () => {
    const loaded = await loadAndLayout(NORMAL_PROJECT);
    expect(loaded.issues.has('constraint-no-targets')).toBe(false);
  });

  it('(7) Symbol Port解決でエラーが無い', async () => {
    const loaded = await loadProject(NORMAL_PROJECT, fsReader);
    expect(loaded.issues.has('symbol-ports-unknown')).toBe(false);
  });
});

describe('Schema CI: 06-best-effort-errors (意図的エラーサンプル, Golden Test)', () => {
  it('(1) JSON parse 自体は成功する (壊れているのは意味的な参照だけ)', async () => {
    const loaded = await loadProject(ERROR_PROJECT, fsReader);
    expect(loaded.issues.has('json-parse-failed')).toBe(false);
  });

  it('(3) ID重複は無い (このサンプルは重複IDではなく他の種類のエラーを検証する)', async () => {
    const circuit = await readCircuitDirectly('examples/06-best-effort-errors/circuit.json');
    expect(findDuplicateIds(circuit)).toEqual([]);
  });

  it('(8) 循環Module参照 (cycle_a ⇄ cycle_b) を検出する', async () => {
    const loaded = await loadProject(ERROR_PROJECT, fsReader);
    expect(loaded.issues.has('cyclic-hierarchy')).toBe(true);
  });

  it('(5) 不正 Endpoint (u_ff_ok.NOPE) を検出する', async () => {
    const loaded = await loadProject(ERROR_PROJECT, fsReader);
    expect(loaded.issues.has('endpoint-unknown-port')).toBe(true);
    const dropped = loaded.issues.all().find((i) => i.code === 'endpoint-unknown-port');
    expect(dropped?.message).toContain('NOPE');
  });

  it('(6) 対象の無い Constraint を検出する', async () => {
    const loaded = await loadAndLayout(ERROR_PROJECT);
    expect(loaded.issues.has('constraint-no-targets')).toBe(true);
  });

  it('(7) 未知 Symbol type を検出する', async () => {
    const loaded = await loadProject(ERROR_PROJECT, fsReader);
    expect(loaded.issues.has('symbol-ports-unknown')).toBe(true);
  });

  it('Golden: 期待する Problem Code と件数が一致する (これ以上増減したら意図せぬ回帰)', async () => {
    const loaded = await loadAndLayout(ERROR_PROJECT);
    const codeCounts = new Map<string, number>();
    for (const i of loaded.issues.all()) {
      codeCounts.set(i.code, (codeCounts.get(i.code) ?? 0) + 1);
    }

    expect(codeCounts.get('cyclic-hierarchy')).toBe(1);
    expect(codeCounts.get('endpoint-unknown-port')).toBe(1);
    expect(codeCounts.get('constraint-no-targets')).toBe(1);
    expect(codeCounts.get('symbol-ports-unknown')).toBe(1);
  });

  it('Best Effort: エラーがあっても正常な Symbol (u_ff_ok) は描画され続ける', async () => {
    const loaded = await loadProject(ERROR_PROJECT, fsReader);
    const top = loaded.model.modules.get('top');
    expect(top).toBeDefined();
    const ok = top!.symbols.find((s) => s.instanceName === 'u_ff_ok');
    expect(ok).toBeDefined();
    expect(ok!.type).toBe('ff');
  });
});
