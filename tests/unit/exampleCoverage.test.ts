/**
 * examples/ 配下の全サンプルを自動列挙して CI に載せる (Acceptance 追加指示 #9)。
 *
 * これまで `examples/feature-showcase/` の7サンプルは、SAMPLES レジストリにも
 * schemaCi.test.ts にも登録されておらず、一度も Load/Layout パイプラインを
 * 通ったことが無かった (848件のテストは全てこれらを素通りしていた)。
 * 原因は「レジストリに登録されたものだけテストする」方式だったこと、かつ
 * ファイル名が `project.json` と `*.project.json` の2種類の命名で混在していた
 * ため単純な glob 漏れも起きやすかったこと。
 *
 * ここでは `examples/**\/*.json` を実際に走査して「project 相当のファイル」を
 * 機械的に検出し (`format` フィールドが `semiconductor-diagram-project` である
 * ことで判定する。ファイル名や配置ディレクトリには依存しない)、1つ残らず
 * Load→Layout まで通す。新しいサンプルを追加しただけで自動的にこの対象へ入る。
 *
 * 既知の壊れているサンプルを黙って許すと「テストが常に green」に戻ってしまうため、
 * 既知の Problem 件数を Golden として明示的に固定する。件数が変わったら
 * (直しても壊しても) このテストが落ちて、更新を強制する。
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { loadProject, type FileReader } from '../../src/core/document/load';
import { layoutDiagram } from '../../src/core/layout/layout';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const EXAMPLES_DIR = path.join(ROOT, 'examples');
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');

/**
 * `examples/` を再帰的に走査し、`format: "semiconductor-diagram-project"` を
 * 持つ JSON ファイルを project として検出する。ファイル名の命名規則に依存しない。
 */
async function discoverProjects(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await discoverProjects(abs)));
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(await readFile(abs, 'utf-8')) as { format?: unknown };
      if (parsed.format === 'semiconductor-diagram-project') {
        out.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
      }
    } catch {
      // JSON parse に失敗するファイルは他の (parse エラー検査を主眼とする) テストへ任せる
    }
  }
  return out;
}

interface KnownState {
  /** ロード自体が failure (project/circuit が読めない等の致命的エラー) にならないこと。 */
  loads: boolean;
  errors: number;
  warnings: number;
}

/**
 * 既知のサンプルごとの Problem 件数 (Golden)。
 *
 * 新しいサンプルを追加したら、このテストが「登録されていないファイルがある」で
 * 落ちるので、ここへ実測値を追記すること。件数が意図せず変わったらここも
 * 更新されるまでテストが落ち続ける (silent regression を防ぐ)。
 *
 * `errors: 0` 以外のサンプルは “既知の未修正バグ” であり、直すことを妨げない
 * (直したらこの数字を減らして更新すればテストは通る)。
 */
const KNOWN: Record<string, KnownState> = {
  'examples/project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/06-best-effort-errors/project.json': { loads: true, errors: 2, warnings: 4 },
  // drawing-defaults.json (06-best-effort-errors から流用) の ff_align/ff_spacing 制約が
  // このフィクスチャの Symbol 構成とは合わないため、既知の warning が1件出る
  'examples/_mcp-draft-test/project.json': { loads: true, errors: 0, warnings: 1 },
  // mcpProductionAcceptance.test.ts 専用 (mcpDraftStore.test.ts と fixture を共有すると
  // Vitest の並列実行でファイル書き込みが競合するため分けてある)。中身は同じ。
  'examples/_mcp-production-test/project.json': { loads: true, errors: 0, warnings: 1 },
  // MCP Write Phase 2 (Multi-file Transaction) 用の v2 (circuit/style/layout 分離) fixture。
  'examples/_mcp-multifile-test/project.json': { loads: true, errors: 0, warnings: 0 },
  // feature-showcase: Phase 10 で全サンプルを再検証・修正した。各サンプルの中身の
  // Port名/Symbol variant誤りが原因で、以前は本物のバグとして Problems が出ていた
  // (詳細は MCP_WRITE_IMPLEMENTATION_PLAN.md の Phase 10 セクションを参照)。
  // showcase-best-effort だけは意図的に壊れた参照を含む Best-effort デモなので
  // errors/warnings が残るのが正しい。
  // Obstacle-aware legacy routing reports the two degraded branches in this
  // deliberately dense hierarchy fixture.
  'examples/feature-showcase/hierarchy-datapath.project.json': { loads: true, errors: 0, warnings: 2 },
  'examples/feature-showcase/logic-arithmetic.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-showcase/memory-clock.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-showcase/cdc-async.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-showcase/concept-prefix.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-showcase/showcase-best-effort.project.json': { loads: true, errors: 1, warnings: 4 },
  'examples/feature-showcase/symbol-catalog.project.json': { loads: true, errors: 0, warnings: 0 },
  // feature-samples: SampleGallery (Welcome画面, PRJ-001) から開く機能別サンプル。
  'examples/feature-samples/style-cascade.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-samples/routing-junctions.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-samples/hierarchy.project.json': { loads: true, errors: 0, warnings: 0 },
  'examples/feature-samples/icg-modes.project.json': { loads: true, errors: 0, warnings: 0 },
};

describe('examples/ 配下の全 project を自動列挙してロードする (未参照サンプルの再発防止)', () => {
  it('ディレクトリ走査で見つかった project と KNOWN の登録が過不足なく一致する', async () => {
    const discovered = (await discoverProjects(EXAMPLES_DIR)).sort();
    const registered = Object.keys(KNOWN).sort();

    const missing = discovered.filter((p) => !registered.includes(p));
    const stale = registered.filter((p) => !discovered.includes(p));

    expect(missing, `KNOWN に未登録の project がある (新規サンプルを追加したら実測値を登録すること): ${JSON.stringify(missing)}`).toEqual([]);
    expect(stale, `KNOWN に登録されているが実在しない project がある (削除されたなら KNOWN からも消すこと): ${JSON.stringify(stale)}`).toEqual([]);
  });

  for (const [projectPath, expected] of Object.entries(KNOWN)) {
    it(`${projectPath}: Load→Layout が実行でき、Problem 件数が既知の値と一致する`, async () => {
      const loaded = await loadProject(projectPath, read, { portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE) });
      const loads = loaded.model.topModule !== '' && loaded.model.modules.size > 0;
      expect(loads, `${projectPath} が意味モデルを構築できなかった`).toBe(expected.loads);

      layoutDiagram(loaded.model, loaded.resolved.drawing, loaded.issues, {});

      const errors = loaded.issues.bySeverity('error');
      const warnings = loaded.issues.bySeverity('warning');

      expect(
        errors.length,
        `${projectPath} の error 件数が Golden と不一致 (実測: ${JSON.stringify(errors.map((e) => e.code))})`,
      ).toBe(expected.errors);
      expect(
        warnings.length,
        `${projectPath} の warning 件数が Golden と不一致 (実測: ${JSON.stringify(warnings.map((w) => w.code))})`,
      ).toBe(expected.warnings);
    });
  }
});
