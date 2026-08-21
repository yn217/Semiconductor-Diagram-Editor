/**
 * v2 project.json (circuit/*.json + style/*.css(SSS) + layout/layout.json) の
 * 読み込み経路の統合テスト。v1 と同じ resolveDocument/buildSemanticModel を通ることを確認する。
 */
import { describe, expect, it } from 'vitest';
import { loadProject, type FileReader } from '../../src/core/document/load';

const PROJECT = `{
  "format": "semiconductor-diagram-project",
  "version": "2.0",
  "topModule": "cpu_core",
  "circuits": ["circuit/cpu-core.json"],
  "stylesheets": ["style/diagram.css"],
  "layout": "layout/layout.json"
}`;

const CIRCUIT = `{
  "format": "semiconductor-circuit",
  "version": "2.0",
  "topModule": "cpu_core",
  "moduleDefinitions": [
    {
      "moduleName": "cpu_core",
      "ports": [
        { "name": "CLK", "direction": "input", "width": 1, "role": "clock" },
        { "name": "DATA_OUT", "direction": "output", "width": 32 }
      ],
      "symbols": [
        {
          "id": "ff-001",
          "type": "ff",
          "variant": "dffr",
          "instanceName": "u_pipe_ff",
          "tags": ["pipeline"],
          "properties": { "width": 32 }
        }
      ],
      "nets": [
        { "name": "clk", "endpoints": ["$self.CLK", "u_pipe_ff.CLK"] }
      ]
    }
  ]
}`;

const DIAGRAM_CSS = `
module {
  content-padding-top: 48pt;
}
symbol[type="ff"] {
  width: 64pt;
  height: 72pt;
}
symbol[tag~="pipeline"] {
  fill: #dbeafe;
}
@constraint pipeline-position {
  type: position;
  targets: #ff-001;
  at: 10 20;
}
`;

const LAYOUT_JSON = `{
  "format": "semiconductor-layout",
  "version": "2.0",
  "id": "demo",
  "symbols": {
    "ff-001": { "position": { "x": 111, "y": 222 } }
  }
}`;

function makeReader(files: Record<string, string>): FileReader {
  return async (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error(`not found: ${path}`);
    return text;
  };
}

describe('v2 project (circuit/style(SSS)/layout 分離)', () => {
  it('複数レイヤ (circuit + diagram.css + layout.json) を読み込み、通常の SemanticModel を構築する', async () => {
    const read = makeReader({
      'project.json': PROJECT,
      'circuit/cpu-core.json': CIRCUIT,
      'style/diagram.css': DIAGRAM_CSS,
      'layout/layout.json': LAYOUT_JSON,
    });

    const loaded = await loadProject('project.json', read);

    expect(loaded.issues.bySeverity('error')).toHaveLength(0);
    expect(loaded.model.topModule).toBe('cpu_core');
    expect(loaded.model.modules.has('cpu_core')).toBe(true);

    // diagram.css の symbol[type="ff"] 型レベル値が DrawingJson へ反映されている
    expect(loaded.resolved.drawing.symbols?.['ff']).toMatchObject({ width: 64, height: 72 });

    // @constraint (position, #ff-001) と layout.json (symbols.ff-001.position) の
    // 両方が layoutConstraints に含まれ、layout.json 側が最終的に勝つ優先度 (priority) を持つ
    const constraints = loaded.resolved.drawing.layoutConstraints ?? [];
    const fromStyle = constraints.find((c) => c.id === 'pipeline-position');
    const fromLayout = constraints.find((c) => c.id === 'layout-symbol-position-ff-001');
    expect(fromStyle).toBeDefined();
    expect(fromLayout).toBeDefined();
    expect((fromLayout!.priority as number) > (fromStyle!.priority ?? 0)).toBe(true);
  });

  it('circuit ファイルが1つも読めない場合はエラーを報告し空ドキュメントへ倒れる', async () => {
    const read = makeReader({ 'project.json': PROJECT });
    const loaded = await loadProject('project.json', read);
    expect(loaded.issues.has('circuit-unreadable')).toBe(true);
    expect(loaded.model.modules.size).toBe(0);
  });

  /**
   * Phase 11 §11.5 Production 検証: 実際の `loadProject` (単体の compileToDrawingJson
   * 直呼びではなく v2 project 全体のロード経路) で、tag selector が type selector より
   * 優先度が高いことを確認する。`symbol[type="ff"]` をファイルの後ろに置いてもなお
   * `symbol[tag~="pipeline"]` が勝つ — 宣言順 (後勝ち) だけを見ていた旧実装なら
   * ここは逆転していたはず (Phase 11 §11.0 監査で発見したバグの Production 再現)。
   */
  it('tag selector が type selector より優先される (実 loadProject、宣言順ではなく優先度)', async () => {
    const cssTagLast = `
      symbol[type="ff"] { fill: #typecolor; }
      symbol[tag~="pipeline"] { fill: #tagcolor; }
    `;
    const cssTypeLast = `
      symbol[tag~="pipeline"] { fill: #tagcolor; }
      symbol[type="ff"] { fill: #typecolor; }
    `;
    for (const css of [cssTagLast, cssTypeLast]) {
      const read = makeReader({
        'project.json': PROJECT,
        'circuit/cpu-core.json': CIRCUIT,
        'style/diagram.css': css,
        'layout/layout.json': LAYOUT_JSON,
      });
      const loaded = await loadProject('project.json', read);
      const symbols = loaded.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
      // tag が type よりファイル内で先でも後でも、常に tag (#tagcolor) が勝つ
      expect(symbols?.fills?.sequential).toBe('#tagcolor');
    }
  });
});
