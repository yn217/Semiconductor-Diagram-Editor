/**
 * MCP Write Phase 10: feature-showcase 全サンプルの Production Pipeline 監査。
 *
 * exampleCoverage.test.ts は Core (`loadProject`/`layoutDiagram`) を直接呼んで
 * Problems の Golden 件数を固定するだけだった。ここではその先、
 * discover → MCP registry (list_projects/open_project) → render_svg → render_png →
 * get_element_map まで、実際に MCP Server 経由で到達できることを検証する。
 *
 * 「filesystem には存在するが MCP Server の list_projects からは一度も
 * 見えない」という Orphan が実際に存在した (`examples/feature-showcase/*.project.json`
 * の平置き命名規約に `listProjects()` が未対応だった)。このテストはその再発を
 * 防ぐ: filesystem 側の discovery と `listProjects()` の結果が一致することを
 * 機械的にチェックする。
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { SAMPLES, sampleReader } from '../../src/core/io/sampleReader';
import { loadProject } from '../../src/core/document/load';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import { listProjects, openProject } from '../../packages/mcp-server/src/projectStore';
import { getElementAt, getElementMap, renderPng, renderSvg } from '../../packages/mcp-server/src/render';

registerBuiltinSymbols();

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const EXAMPLES_DIR = path.join(ROOT, 'examples');

/** filesystem を再帰的に走査し、`format: "semiconductor-diagram-project"` を project として検出する。 */
async function discoverProjectFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await discoverProjectFiles(abs)));
      continue;
    }
    if (!entry.name.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(await readFile(abs, 'utf-8')) as { format?: unknown };
      if (parsed.format === 'semiconductor-diagram-project') {
        out.push(path.relative(ROOT, abs).replace(/\\/g, '/'));
      }
    } catch {
      // JSON parse エラーは他のテストへ任せる
    }
  }
  return out;
}

const FEATURE_SHOWCASE_SAMPLES = [
  'feature-showcase/hierarchy-datapath',
  'feature-showcase/logic-arithmetic',
  'feature-showcase/memory-clock',
  'feature-showcase/cdc-async',
  'feature-showcase/concept-prefix',
  'feature-showcase/symbol-catalog',
];

describe('Orphan 監査: filesystem の project と MCP list_projects の一致 (Phase 10)', () => {
  it('filesystem に存在する project が全て list_projects からも見える (Unregistered サンプルの再発防止)', async () => {
    const discovered = await discoverProjectFiles(EXAMPLES_DIR);
    const registered = (await listProjects()).map((p) => p.projectPath);

    const missing = discovered.filter((p) => !registered.includes(p));
    expect(missing, `filesystem には存在するが list_projects から見えない project: ${JSON.stringify(missing)}`).toEqual([]);
  });

  it('list_projects が返す project は全て filesystem にも実在する (registry 上の幽霊エントリの検出)', async () => {
    const discovered = await discoverProjectFiles(EXAMPLES_DIR);
    const registered = (await listProjects()).map((p) => p.projectPath);

    const ghosts = registered.filter((p) => !discovered.includes(p));
    expect(ghosts, `list_projects には存在するが filesystem に実在しない project: ${JSON.stringify(ghosts)}`).toEqual([]);
  });

  it('feature-showcase の7サンプル全てが list_projects から到達できる', async () => {
    const projects = await listProjects();
    const ids = projects.map((p) => p.projectId);
    for (const sampleId of [...FEATURE_SHOWCASE_SAMPLES, 'feature-showcase/showcase-best-effort']) {
      expect(ids, `${sampleId} が list_projects に無い`).toContain(sampleId);
    }
  });

  it('GUI の Sample Selector (SAMPLES) も同じ Orphan を独立に持っていた: feature-showcase の7サンプルが選択肢に出る', () => {
    const ids = SAMPLES.map((s) => s.id);
    for (const sampleId of [...FEATURE_SHOWCASE_SAMPLES, 'feature-showcase/showcase-best-effort']) {
      expect(ids, `${sampleId} が Sample Selector (SAMPLES) に無い`).toContain(sampleId);
    }
    // MCP Write のテスト専用 fixture (`_mcp-*`) は人間向け Sample Selector には出さない
    expect(ids.some((id) => id.startsWith('_mcp'))).toBe(false);
  });

  it('Sample Selector の各エントリが実際に sampleReader で読めて Load→Layout まで通る', async () => {
    for (const entry of SAMPLES) {
      const loaded = await loadProject(entry.projectPath, sampleReader, {
        portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
      });
      expect(loaded.model.topModule, `${entry.id} (${entry.projectPath}) が意味モデルを構築できない`).not.toBe('');
    }
  });
});

describe('feature-showcase Production Pipeline (discover → load → semantic → layout → render_svg)', () => {
  for (const sampleId of FEATURE_SHOWCASE_SAMPLES) {
    it(`${sampleId}: open_project → render_svg が Problems ゼロで通る`, async () => {
      const opened = await openProject(sampleId);
      expect(opened, `${sampleId} が open_project できない`).toBeDefined();
      expect(opened!.loaded.issues.bySeverity('error')).toEqual([]);
      expect(opened!.loaded.issues.bySeverity('warning')).toEqual([]);

      const rendered = await renderSvg(sampleId);
      expect(rendered.ok, `${sampleId} の render_svg が失敗: ${JSON.stringify(rendered)}`).toBe(true);
      if (!rendered.ok) return;
      expect(rendered.svg).toContain('<svg');
    });
  }

  // showcase-best-effort は意図的に壊れたサンプルなので、Problems ゼロは要求しない
  // (render_svg 自体は best-effort で成立することだけを確認する)
  it('feature-showcase/showcase-best-effort: 意図的な Problems があっても render_svg は成立する (best-effort)', async () => {
    const rendered = await renderSvg('feature-showcase/showcase-best-effort');
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    expect(rendered.svg).toContain('<svg');
  });

  it('render_png → get_element_map → get_element_at まで実際に1サンプル (hierarchy-datapath) で通す', async () => {
    const sampleId = 'feature-showcase/hierarchy-datapath';

    const png = await renderPng(sampleId);
    expect(png.ok).toBe(true);
    if (!png.ok) return;
    expect(png.mimeType).toBe('image/png');
    expect(png.width).toBeGreaterThan(0);

    const map = getElementMap(png.renderId);
    expect(map.ok).toBe(true);
    if (!map.ok) return;
    expect(map.entities.length).toBeGreaterThan(0);

    const target = map.entities[0]!;
    const cx = target.boundingBox.x + target.boundingBox.w / 2;
    const cy = target.boundingBox.y + target.boundingBox.h / 2;
    const hit = getElementAt(png.renderId, { x: cx, y: cy });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    expect(hit.hits.some((h) => h.stableId === target.stableId)).toBe(true);
  });
});
