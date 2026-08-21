/**
 * project.json を起点にした読み込み一式。
 *
 * ファイルの取得方法 (fetch / File System Access API / fs / テスト用のメモリ) は
 * `FileReader` として外から渡す。core を環境非依存に保ち、Vitest から素で叩けるようにする。
 */

import { IssueCollector } from '../issues/issues';
import { parseTolerant, type ParseRepair } from '../schema/tolerantParse';
import { validate, type SchemaName } from '../schema/validate';
import { buildSemanticModel, type SemanticModel, type SymbolPortProvider } from '../model/semantic';
import { expandGenerated } from '../model/generate';
import type { CircuitJson, DrawingJson, DrawingPortPlacementJson, ModuleDefinitionJson, ProjectJson, UserOverridesJson } from '../model/types';
import { mergeLayers } from '../merge/merge';
import { parseStylesheet } from '../style/parser';
import { compileConstraints, compileToDrawingJson, type StyleSource } from '../style/compile';
import type { CascadeIssue } from '../style/cascade';
import { compileLayoutConstraints, layoutModulePresentation, layoutNetLabels, layoutNetWaypoints, layoutPortPlacements, type LayoutJson } from '../layout/layoutDocument';
import { resolveDocument, type DocumentLayer, type ResolvedDocument } from './resolve';

/** パスを受け取りテキストを返す。相対パスは project.json からの相対で渡される。 */
export type FileReader = (path: string) => Promise<string>;

export interface LoadOptions {
  portProvider?: SymbolPortProvider;
  diagram?: DocumentLayer;
  transient?: DocumentLayer;
  /**
   * 直近に成功した解決結果。今回の読み込みが全面的に失敗したときに
   * これを返して描画を維持する (§8 preserveLastValidRender)。
   */
  lastValid?: LoadedProject;
}

export interface LoadedProject {
  project: ProjectJson | undefined;
  resolved: ResolvedDocument;
  model: SemanticModel;
  issues: IssueCollector;
  /** last-valid へフォールバックした場合に true。 */
  usedFallback: boolean;
  /** v2 (layout.json) のみ: Module 単位の presentation 上書き。UI 側の初期値として使う。 */
  layoutModulePresentation?: Record<string, string>;
}

/** v2 project.json (`circuits`/`stylesheets` を持つ) かどうか。 */
function isV2Project(project: ProjectJson): boolean {
  return Array.isArray(project.circuits) && project.circuits.length > 0;
}

export async function loadProject(
  projectPath: string,
  read: FileReader,
  options: LoadOptions = {},
): Promise<LoadedProject> {
  const issues = new IssueCollector();

  const project = await readJson<ProjectJson>(projectPath, 'project', read, issues);
  if (!project) return fallback(issues, options);

  const base = dirname(projectPath);

  if (isV2Project(project)) {
    return loadProjectV2(project, base, read, issues, options);
  }

  const circuit = project.circuit
    ? await readJson<CircuitJson>(join(base, project.circuit), 'circuit', read, issues)
    : undefined;

  if (!circuit) {
    issues.error({
      scope: 'document',
      code: 'circuit-unreadable',
      message: `circuit を読み込めなかった: ${String(project.circuit)}`,
      action: 'fallback',
      pointer: '/circuit',
    });
    return fallback(issues, options, project);
  }

  const drawingDefaults = project.drawing?.defaults
    ? await readJson<DrawingJson>(join(base, project.drawing.defaults), 'drawing', read, issues)
    : undefined;

  const userOverrides: UserOverridesJson[] = [];
  for (const rel of project.drawing?.overrides ?? []) {
    const o = await readJson<UserOverridesJson>(
      join(base, rel),
      'user-overrides',
      read,
      issues,
    );
    // 上書きファイルが1つ壊れていても、他の層は生かす
    if (o) userOverrides.push(o);
  }

  return buildFrom(
    { drawingDefaults, circuit, userOverrides, diagram: options.diagram, transient: options.transient },
    project,
    issues,
    options,
  );
}

/**
 * v2 project.json (指示B): circuit/*.json (複数可) + style/*.css (SSS) + layout/layout.json。
 * SSS は `compileToDrawingJson`/`compileConstraints` で既存の DrawingJson/ConstraintJson[] へ
 * コンパイルするだけなので、以降 (resolveDocument 以降) は v1 と完全に同じ経路を通る。
 */
async function loadProjectV2(
  project: ProjectJson,
  base: string,
  read: FileReader,
  issues: IssueCollector,
  options: LoadOptions,
): Promise<LoadedProject> {
  const circuitLayers: CircuitJson[] = [];
  for (const rel of project.circuits ?? []) {
    const c = await readJson<CircuitJson>(join(base, rel), 'circuit', read, issues);
    if (c) circuitLayers.push(c);
  }
  if (circuitLayers.length === 0) {
    issues.error({
      scope: 'document',
      code: 'circuit-unreadable',
      message: 'circuits に指定されたファイルを1つも読み込めなかった',
      action: 'fallback',
      pointer: '/circuits',
    });
    return fallback(issues, options, project);
  }
  const circuit = mergeLayers<CircuitJson>(circuitLayers);
  if (project.topModule) circuit.topModule = project.topModule;

  const styleIssues: CascadeIssue[] = [];
  const styleSources: StyleSource[] = [];
  let order = 0;
  for (const rel of project.stylesheets ?? []) {
    const path = join(base, rel);
    try {
      const text = await read(path);
      styleSources.push({ file: path, order: order++, sheet: parseStylesheet(text) });
    } catch (e) {
      issues.error({
        scope: 'document',
        code: 'file-unreadable',
        message: `${path} を読み込めない: ${e instanceof Error ? e.message : String(e)}`,
        action: 'skip',
      });
    }
  }

  const circuitSymbols = flattenSymbols(circuit);
  const drawingDefaults = compileToDrawingJson(styleSources, styleIssues, circuitSymbols);
  const styleConstraints = compileConstraints(styleSources, circuitSymbols, styleIssues);

  let layoutModulePresentationOut: Record<string, string> | undefined;
  let layoutConstraints = styleConstraints;
  let netOverrides: Record<string, { x: number; y: number }[]> | undefined;
  let viewSettings: DrawingJson['view'];
  let guides: DrawingJson['guides'];
  let portPlacements: DrawingPortPlacementJson[] | undefined;
  let netLabels: DrawingJson['netLabels'];

  if (project.layout) {
    const layout = await readJson<LayoutJson>(join(base, project.layout), 'layout', read, issues);
    if (layout) {
      // layout.json は @constraint より後 (=優先度で勝つ) に置く
      layoutConstraints = [...styleConstraints, ...compileLayoutConstraints(layout)];
      layoutModulePresentationOut = layoutModulePresentation(layout);
      const waypoints = layoutNetWaypoints(layout);
      if (waypoints.size > 0) netOverrides = Object.fromEntries(waypoints);
      viewSettings = layout.view as DrawingJson['view'];
      guides = layout.guides;
      const placements = layoutPortPlacements(layout);
      if (Object.keys(placements).length > 0) {
        portPlacements = Object.entries(placements).map(([portRef, anchor]) => ({
          id: `layout-port-placement-${portRef.replace(/[^A-Za-z0-9_-]/g, '-')}`,
          portRef,
          anchor,
        }));
      }
      const labels = layoutNetLabels(layout);
      if (labels.length > 0) netLabels = labels;
    }
  }

  for (const i of styleIssues) {
    issues.warn({
      scope: 'document',
      code: 'style-issue',
      message: `${i.file}:${i.line}${i.property ? ` (${i.property})` : ''}: ${i.message}`,
      action: 'skip',
    });
  }

  const drawingWithConstraints: DrawingJson = {
    ...drawingDefaults,
    layoutConstraints,
    ...(netOverrides ? { layoutNetOverrides: netOverrides } : {}),
    ...(viewSettings ? { view: viewSettings } : {}),
    ...(guides ? { guides } : {}),
    ...(portPlacements ? { portPlacements } : {}),
    ...(netLabels ? { netLabels } : {}),
  };

  const userOverrides: UserOverridesJson[] = [];
  for (const rel of project.drawing?.overrides ?? []) {
    const o = await readJson<UserOverridesJson>(join(base, rel), 'user-overrides', read, issues);
    if (o) userOverrides.push(o);
  }

  const result = buildFrom(
    {
      drawingDefaults: drawingWithConstraints,
      circuit,
      userOverrides,
      diagram: options.diagram,
      transient: options.transient,
    },
    project,
    issues,
    options,
  );
  return layoutModulePresentationOut
    ? { ...result, layoutModulePresentation: layoutModulePresentationOut }
    : result;
}

function flattenSymbols(
  circuit: CircuitJson,
): { id: string; type: string; variant?: string; moduleName?: string; tags?: readonly string[] }[] {
  const out: { id: string; type: string; variant?: string; moduleName?: string; tags?: readonly string[] }[] = [];
  for (const mod of (circuit.moduleDefinitions ?? []) as ModuleDefinitionJson[]) {
    for (const s of mod.symbols ?? []) {
      const tags = Array.isArray((s as Record<string, unknown>)['tags'])
        ? ((s as Record<string, unknown>)['tags'] as string[])
        : undefined;
      out.push({ id: s.id, type: s.type, variant: s.variant, moduleName: mod.moduleName, tags });
    }
  }
  return out;
}

/** 既にパース済みのオブジェクトから組み立てる。テストと JSON エディタ経由の再解決で使う。 */
export function buildFrom(
  input: {
    drawingDefaults?: Partial<DrawingJson>;
    circuit?: Partial<CircuitJson>;
    userOverrides?: readonly UserOverridesJson[];
    diagram?: DocumentLayer;
    transient?: DocumentLayer;
  },
  project: ProjectJson | undefined,
  issues: IssueCollector,
  options: LoadOptions = {},
): LoadedProject {
  const resolved = resolveDocument(input, issues);

  // symbol-array / generated-circuit を先に展開する (仕様書 §5.3)。
  // 以降のレイヤからは手書きの Symbol と区別が付かない
  const expanded = expandGenerated(resolved.circuit, issues);
  resolved.circuit = expanded.circuit;
  if (expanded.generated.symbols > 0) {
    issues.count('generated-symbols', expanded.generated.symbols, expanded.generated.symbols);
  }

  const model = buildSemanticModel(resolved.circuit, issues, {
    portProvider: options.portProvider,
  });
  return { project, resolved, model, issues, usedFallback: false };
}

// ---------------------------------------------------------------- 内部

async function readJson<T>(
  path: string,
  schema: SchemaName,
  read: FileReader,
  issues: IssueCollector,
): Promise<T | undefined> {
  let text: string;
  try {
    text = await read(path);
  } catch (e) {
    issues.error({
      scope: 'document',
      code: 'file-unreadable',
      message: `${path} を読み込めない: ${e instanceof Error ? e.message : String(e)}`,
      action: 'skip',
    });
    return undefined;
  }

  const parsed = parseTolerant<T>(text);
  reportRepairs(path, parsed.repairs, issues);

  if (!parsed.ok) {
    issues.error({
      scope: 'document',
      code: 'json-parse-failed',
      message: `${path} の JSON を解析できない: ${parsed.error}`,
      action: 'fallback',
      detail: { offset: parsed.offset },
    });
    return undefined;
  }

  // 検証エラーは読み込みを止めない。best-effort で先へ進む (§8)。
  const result = validate(schema, parsed.value);
  for (const err of result.errors) {
    issues.warn({
      scope: 'document',
      code: `schema-${err.keyword}`,
      message: `${path}${err.pointer}: ${err.message}`,
      action: 'force-render',
      pointer: err.pointer,
    });
  }

  return parsed.value;
}

function reportRepairs(path: string, repairs: readonly ParseRepair[], issues: IssueCollector): void {
  for (const r of repairs) {
    issues.warn({
      scope: 'document',
      code: `json-repair-${r.kind}`,
      message: `${path}: ${r.message}`,
      action: 'fallback',
      detail: { offset: r.offset },
    });
  }
}

/** last-valid AST があればそれを返し、無ければ空ドキュメントを返す (§8)。 */
function fallback(
  issues: IssueCollector,
  options: LoadOptions,
  project?: ProjectJson,
): LoadedProject {
  const last = options.lastValid;
  if (last) {
    issues.warn({
      scope: 'document',
      code: 'used-last-valid',
      message: '読み込みに失敗したため、直前の正常な状態を表示している',
      action: 'fallback',
    });
    return { ...last, issues, usedFallback: true };
  }
  return buildFrom({}, project, issues, options);
}

function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i <= 0 ? '' : p.slice(0, i);
}

function join(base: string, rel: string): string {
  if (base === '') return normalize(rel);
  return normalize(`${base}/${rel}`);
}

/** `./` と `../` を畳む。ブラウザでも Node でも同じ結果にするため自前で処理する。 */
function normalize(p: string): string {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return (p.startsWith('/') ? '/' : '') + out.join('/');
}
