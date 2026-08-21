/**
 * ドキュメント状態。
 *
 * 保持するのは **解決前のレイヤ群** であって解決結果ではない (仕様書 §3.2)。
 * `loaded` は派生値で、レイヤが変わるたびに作り直す。
 *
 * GUI 編集はすべて `edit()` を通り、user-overrides レイヤへの差分として入る。
 * ここを迂回して解決済みモデルを直接書き換える経路を作らないこと——
 * 保存しても再現しない図ができる。
 *
 * Phase 11 (SSS/Style System 完全化) で v2 project の style/layout 編集が加わった。
 * v2 の diagram.css / layout.json は「レイヤ」ではなく実ファイルなので、
 * `layers` とは別に `fileOverlay` (repo-relative path → 編集後テキスト) で持つ。
 * 実ファイルへの読み書きは `ProjectWorkspace` (`core/io/workspace.ts`) を介して行い、
 * GUI 専用の File I/O をこのファイルや App.tsx に直接書かない (11.A)。
 * `fileOverlay` はあくまで編集中 state/undo-redo/preview 用であって、それ自体を
 * v2 の正式な保存形式にしない —— 最終的には必ず `saveToDirectory()` で
 * Workspace 経由の実ファイルへ書き戻ってはじめて「保存された」ことになる。
 */

import { create } from 'zustand';

import { IssueCollector } from '../core/issues/issues';
import { buildFrom, loadProject, type FileReader, type LoadedProject } from '../core/document/load';
import { updateLayout, updateStyle, type LayoutMutationOp, type StyleUpdateOp } from '../core/document/styleMutation';
import { isPermissionError, type ProjectWorkspace } from '../core/io/workspace';
import type { SymbolPortProvider } from '../core/model/semantic';
import type { DiagramLayout } from '../core/layout/types';
import type { DocumentLayer } from '../core/document/resolve';
import { parseTolerant } from '../core/schema/tolerantParse';
import type {
  CircuitJson,
  DrawingJson,
  GuideJson,
  ProjectJson,
  UserOverridesJson,
} from '../core/model/types';
import {
  canRedo,
  canUndo,
  EMPTY_HISTORY,
  pushHistory,
  redo as redoHistory,
  undo as undoHistory,
  type EditableLayers,
  type History,
} from './history';

/** `project.json` からの相対パスを畳む。ブラウザでも Node でも同じ結果にするため自前で処理する。 */
function dirnameOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i <= 0 ? '' : p.slice(0, i);
}
function joinPath(base: string, rel: string): string {
  const raw = base === '' ? rel : `${base}/${rel}`;
  const out: string[] = [];
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

/** v2 project (`circuits`/`stylesheets` を持つ) かどうか。`load.ts` の `isV2Project` と同じ判定。 */
function isV2(project: ProjectJson | undefined): boolean {
  return Array.isArray(project?.circuits) && project.circuits.length > 0;
}

/** v2 project の layout.json / 末尾 stylesheet への絶対 (read-root からの相対) パス。 */
function layoutPathOf(projectPath: string, project: ProjectJson | undefined): string | undefined {
  if (typeof project?.layout !== 'string' || project.layout.length === 0) return undefined;
  return joinPath(dirnameOf(projectPath), project.layout);
}
function stylePathOf(projectPath: string, project: ProjectJson | undefined): string | undefined {
  const sheets = project?.stylesheets;
  if (!Array.isArray(sheets) || sheets.length === 0) return undefined;
  return joinPath(dirnameOf(projectPath), String(sheets[sheets.length - 1]));
}

function circuitPathsOf(projectPath: string, project: ProjectJson | undefined): string[] {
  const circuits = project?.circuits;
  if (!Array.isArray(circuits)) return [];
  const base = dirnameOf(projectPath);
  return circuits
    .filter((path): path is string => typeof path === 'string' && path.length > 0)
    .map((path) => joinPath(base, path));
}

/**
 * 編集可能なレイヤ一式。project は読み込み元の情報で、編集対象ではない。
 *
 * `EditableLayers` (history.ts) は `fileOverlay` を含むが、それは「今このスナップショット時点の
 * style/layout オーバーレイ」であって `layers` (このストアの現在値) 側には別の
 * トップレベル state フィールド (`fileOverlay`) として持つ。ここで extends すると
 * `layers` を作るすべての箇所で不要な `fileOverlay` 指定を強制してしまうため、
 * 必要なフィールドだけを明示的に複製する。
 */
export interface DocumentLayers {
  project: ProjectJson | undefined;
  circuit: Partial<CircuitJson> | undefined;
  drawingDefaults: Partial<DrawingJson> | undefined;
  overrides: UserOverridesJson;
}

/** 履歴に載せる部分だけを取り出す。 */
function cloneHistoryValue<T>(value: T): T {
  // History entries must be immutable snapshots. Sharing circuit/drawing object
  // references makes a later mutation rewrite the `before` state as well.
  // DiagramLayout also contains renderer callbacks from the symbol registry;
  // structuredClone cannot clone functions. Preserve function references while
  // recursively copying the data containers used by the layout tree.
  const seen = new WeakMap<object, unknown>();
  const clone = (current: unknown): unknown => {
    if (current === null || typeof current !== 'object') return current;
    const existing = seen.get(current);
    if (existing !== undefined) return existing;
    if (current instanceof Date) return new Date(current.getTime());
    if (current instanceof Map) {
      const result = new Map<unknown, unknown>();
      seen.set(current, result);
      for (const [key, item] of current) result.set(clone(key), clone(item));
      return result;
    }
    if (current instanceof Set) {
      const result = new Set<unknown>();
      seen.set(current, result);
      for (const item of current) result.add(clone(item));
      return result;
    }
    if (Array.isArray(current)) {
      const result: unknown[] = [];
      seen.set(current, result);
      for (const item of current) result.push(clone(item));
      return result;
    }
    const result = Object.create(Object.getPrototypeOf(current)) as Record<PropertyKey, unknown>;
    seen.set(current, result);
    for (const key of Reflect.ownKeys(current)) {
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor?.enumerable) result[key] = clone((current as Record<PropertyKey, unknown>)[key]);
    }
    return result;
  };
  return clone(value) as T;
}

function overridePathsOf(projectPath: string, project: ProjectJson | undefined): string[] {
  const overrides = project?.drawing?.overrides;
  if (!Array.isArray(overrides)) return [];
  const base = dirnameOf(projectPath);
  return overrides
    .filter((path): path is string => typeof path === 'string' && path.length > 0)
    .map((path) => joinPath(base, path));
}

function snapshot(layers: DocumentLayers, fileOverlay: Record<string, string>, layout?: DiagramLayout): EditableLayers & { layout?: DiagramLayout } {
  return {
    circuit: layers.circuit === undefined ? undefined : cloneHistoryValue(layers.circuit),
    drawingDefaults: layers.drawingDefaults === undefined ? undefined : cloneHistoryValue(layers.drawingDefaults),
    overrides: cloneHistoryValue(layers.overrides),
    fileOverlay: cloneHistoryValue(fileOverlay),
    ...(layout ? { layout: cloneHistoryValue(layout) } : {}),
  };
}

const EMPTY_OVERRIDES: UserOverridesJson = {
  format: 'semiconductor-user-overrides',
  version: '1.0',
};

/** `loadProject` を呼びつつ実際に読まれた全パスを記録する。MCP `projectStore.ts` の `recordingReader` と同じ発想。 */
async function loadWithRecording(
  projectPath: string,
  read: FileReader,
  options: Parameters<typeof loadProject>[2],
): Promise<{ loaded: LoadedProject; readPaths: string[] }> {
  const reads = new Set<string>();
  const recording: FileReader = async (p) => {
    const text = await read(p);
    reads.add(p);
    return text;
  };
  const loaded = await loadProject(projectPath, recording, options);
  return { loaded, readPaths: [...reads] };
}

/** `fileOverlay` を優先し、無ければ Workspace/元の read から読む FileReader。 */
function overlayReader(base: FileReader, overlay: Record<string, string>): FileReader {
  return async (path) => {
    if (Object.prototype.hasOwnProperty.call(overlay, path)) return overlay[path]!;
    return base(path);
  };
}

export type SaveResult =
  | { ok: true }
  | { ok: false; error: 'no-workspace' | 'external-modification' | 'write-failed' | 'permission-denied' };

export interface DocumentState {
  layers: DocumentLayers;
  loaded: LoadedProject | undefined;
  loading: boolean;
  lastValid: LoadedProject | undefined;
  /** GUI 一時状態。保存されず、履歴にも残らない。 */
  transient: DocumentLayer;
  history: History;
  /** Current layout-only history state (explicit reroute result). */
  layoutSnapshot: DiagramLayout | undefined;
  portProvider: SymbolPortProvider | undefined;
  /** 直近の操作名。Status バーに出す。 */
  lastAction: string | undefined;

  // ---- Phase 11: v2-aware workspace persistence ----
  /** 開いている project が v2 (`circuits`/`stylesheets`) かどうか。open 時点で確定させ、以降揺らさない (11.D)。 */
  isV2: boolean;
  /** 開いた project.json への repo-relative パス。`undefined` は何も開いていない/レイヤのみの状態 (テスト等)。 */
  projectPath: string | undefined;
  /** open 時点の read 関数。overlay-aware な再読み込みで、overlay に無いファイルを読むのに使う。 */
  baseRead: FileReader | undefined;
  /** 実ディレクトリ (File System Access API)。無ければ v2 の style/layout 編集は保存できない (プレビューは可)。 */
  workspace: ProjectWorkspace | undefined;
  /** v2: layout.json への repo-relative パス。 */
  layoutFilePath: string | undefined;
  /** v2: 末尾 stylesheet (diagram.css) への repo-relative パス。書き込みはここへ集約する。 */
  styleFilePath: string | undefined;
  /** style/layout ファイルへの編集オーバーレイ (repo-relative path → 編集後テキスト)。保存前の編集中 state。 */
  fileOverlay: Record<string, string>;
  /** open 時点で `loadProject` が実際に読んだ全パス。revision 計算・外部変更検出の対象集合。 */
  readPaths: string[];
  /** open (または直近の save) 時点の revision。11.F の外部変更検出の基準。 */
  openedRevision: string | undefined;
  /** 直近の保存操作の結果。UI がエラー表示に使う。 */
  saveError: string | undefined;

  setPortProvider: (p: SymbolPortProvider) => void;
  /** 既存の FileReader ベースの open。サンプル選択・テストなど、実ディレクトリを介さない読み込みに使う。 */
  open: (projectPath: string, read: FileReader) => Promise<void>;
  /** `ProjectWorkspace` (File System Access API 等) 経由で project folder を開く (11.B)。 */
  openWorkspace: (workspace: ProjectWorkspace, projectPath: string) => Promise<void>;

  /**
   * override レイヤを書き換え、履歴へ積む。
   * `mutate` は現在の overrides を受け取り、新しい overrides を返す純関数。
   */
  edit: (
    label: string,
    mutate: (current: UserOverridesJson) => UserOverridesJson,
    mergeKey?: string,
  ) => void;

  /** circuit レイヤの編集 (rename、JSON エディタ)。 */
  editCircuit: (label: string, mutate: (current: CircuitJson) => CircuitJson) => void;

  /**
   * v2 の circuit source file まで含めて編集する。
   * Module Definition の所有変更など、Project Folderへ保存して再読込できる必要がある
   * Transactionはこちらを使う。複数 circuit file に跨る変更も Undo 1回にまとめる。
   */
  editCircuitAt: (
    label: string,
    mutate: (current: CircuitJson) => CircuitJson,
    layoutOps?: readonly LayoutMutationOp[],
  ) => Promise<void>;

  /** drawing-defaults レイヤの編集 (JSON エディタ)。 */
  editDrawing: (label: string, mutate: (current: DrawingJson) => DrawingJson) => void;
  /** v2ではlayout.jsonへ、v1ではdrawing defaultsへガイド定義を保存する。 */
  updateGuidesAt: (label: string, guides: readonly GuideJson[]) => Promise<void>;

  /**
   * v2 project の diagram.css (末尾 stylesheet) を Style Inspector / MCP と共通の
   * `updateStyle()` (`core/document/styleMutation.ts`) で編集する (11.3/11.4)。
   * v2 かつ styleFilePath が無ければ何もしない (v1 project には適用できない)。
   */
  updateStyleAt: (label: string, ops: readonly StyleUpdateOp[]) => Promise<void>;

  /**
   * v2 project の layout.json を Canvas drag/resize / MCP と共通の `updateLayout()` で
   * 編集する (11.2/11.3)。v1 project では旧来どおり `edit()` (drawing.layoutConstraints)
   * を使うこと —— v2 で `drawing.layoutConstraints` に書くのは禁止 (11.2/11.C)。
   */
  updateLayoutAt: (label: string, ops: readonly LayoutMutationOp[]) => Promise<void>;
  /** Add an explicit layout-only transaction to the shared Undo/Redo history. */
  recordLayoutHistory: (label: string, before: DiagramLayout, after: DiagramLayout) => void;

  /**
   * `fileOverlay` を実ファイルへ書き戻す (11.C/11.E)。File System Access API に
   * OS レベルの複数ファイル atomic commit は無いため、ここは best-effort な
   * 順次書き込みであり、MCP (Node) 側の snapshot+rollback transaction と同等だとは
   * 主張しない。書き込み前に `openedRevision` と現在のディスク内容を比較し、
   * 一致しなければ外部変更ありとして書き込みを止める (11.F)。
   */
  saveToDirectory: () => Promise<SaveResult>;

  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: () => boolean;
  canRedo: () => boolean;

  setTransient: (layer: DocumentLayer) => void;
};

/** レイヤから解決結果を作り直す (in-memory のみ。style/layout ファイル編集は経由しない)。 */
function rebuild(
  layers: DocumentLayers,
  transient: DocumentLayer,
  portProvider: SymbolPortProvider | undefined,
): LoadedProject {
  const issues = new IssueCollector();
  return buildFrom(
    {
      drawingDefaults: layers.drawingDefaults,
      circuit: layers.circuit,
      userOverrides: [layers.overrides],
      transient,
    },
    layers.project,
    issues,
    { portProvider },
  );
}

export const useDocumentStore = create<DocumentState>((set, get) => ({
  layers: { project: undefined, circuit: undefined, drawingDefaults: undefined, overrides: EMPTY_OVERRIDES },
  loaded: undefined,
  loading: false,
  lastValid: undefined,
  transient: {},
  history: EMPTY_HISTORY,
  layoutSnapshot: undefined,
  portProvider: undefined,
  lastAction: undefined,

  isV2: false,
  projectPath: undefined,
  baseRead: undefined,
  workspace: undefined,
  layoutFilePath: undefined,
  styleFilePath: undefined,
  fileOverlay: {},
  readPaths: [],
  openedRevision: undefined,
  saveError: undefined,

  setPortProvider: (portProvider) => set({ portProvider }),

  open: async (projectPath, read) => {
    set({ loading: true });
    const { lastValid, portProvider, transient } = get();
    const { loaded, readPaths } = await loadWithRecording(projectPath, read, { lastValid, portProvider, transient });

    set({
      layers: {
        project: loaded.project,
        circuit: loaded.resolved.circuit,
        // 読み込んだ時点の描画設定を defaults 層として保持する。
        // 以降の GUI 編集は overrides 層に積まれるので、元ファイルは汚れない
        drawingDefaults: loaded.resolved.drawing,
        overrides: EMPTY_OVERRIDES,
      },
      loaded,
      loading: false,
      history: EMPTY_HISTORY,
      layoutSnapshot: undefined,
      lastAction: undefined,
      lastValid: loaded.usedFallback ? lastValid : loaded,

      isV2: isV2(loaded.project),
      projectPath,
      baseRead: read,
      workspace: undefined,
      layoutFilePath: layoutPathOf(projectPath, loaded.project),
      styleFilePath: stylePathOf(projectPath, loaded.project),
      fileOverlay: {},
      readPaths,
      openedRevision: undefined,
      saveError: undefined,
    });
  },

  openWorkspace: async (workspace, projectPath) => {
    set({ loading: true });
    const { lastValid, portProvider, transient } = get();
    const read: FileReader = (p) => workspace.readText(p);
    const { loaded, readPaths } = await loadWithRecording(projectPath, read, { lastValid, portProvider, transient });
    const openedRevision = await workspace.getRevision(readPaths);

    set({
      layers: {
        project: loaded.project,
        circuit: loaded.resolved.circuit,
        drawingDefaults: loaded.resolved.drawing,
        overrides: EMPTY_OVERRIDES,
      },
      loaded,
      loading: false,
      history: EMPTY_HISTORY,
      layoutSnapshot: undefined,
      lastAction: `Project folder を開いた: ${workspace.name}`,
      lastValid: loaded.usedFallback ? lastValid : loaded,

      isV2: isV2(loaded.project),
      projectPath,
      baseRead: read,
      workspace,
      layoutFilePath: layoutPathOf(projectPath, loaded.project),
      styleFilePath: stylePathOf(projectPath, loaded.project),
      fileOverlay: {},
      readPaths,
      openedRevision,
      saveError: undefined,
    });
  },

  edit: async (label, mutate, mergeKey) => {
    const { layers, transient, portProvider, history, fileOverlay } = get();
    const nextOverrides = mutate(layers.overrides);
    if (nextOverrides === layers.overrides) return;

    const state = get();
    const existingOverridePath = state.isV2 && state.projectPath
      ? overridePathsOf(state.projectPath, layers.project)[0]
      : undefined;
    const overridePath = state.isV2 && state.projectPath
      ? existingOverridePath ?? joinPath(dirnameOf(state.projectPath), 'user-overrides.json')
      : undefined;
    if (overridePath && state.baseRead && state.projectPath) {
      const nextOverlay = {
        ...fileOverlay,
        [overridePath]: `${JSON.stringify(nextOverrides, null, 2)}\n`,
      };
      if (!existingOverridePath) {
        const projectText = await overlayReader(state.baseRead, fileOverlay)(state.projectPath).catch(() => undefined);
        const parsedProject = projectText === undefined ? undefined : parseTolerant<ProjectJson>(projectText);
        if (parsedProject?.ok) {
          const relativeOverridePath = overridePath.slice(dirnameOf(state.projectPath).length + (dirnameOf(state.projectPath) ? 1 : 0));
          const currentOverrides = parsedProject.value.drawing?.overrides ?? [];
          const projectDrawing = parsedProject.value.drawing ?? {};
          nextOverlay[state.projectPath] = `${JSON.stringify({
            ...parsedProject.value,
            drawing: {
              ...projectDrawing,
              overrides: [...currentOverrides, relativeOverridePath],
            },
          }, null, 2)}\n`;
        }
      }
      const nextLayers = { ...layers, overrides: nextOverrides };
      await rebuildFromOverlay(get, set, {
        label,
        nextOverlay,
        layers: nextLayers,
        transient,
        portProvider,
        history,
        projectPath: state.projectPath,
        baseRead: state.baseRead,
        layoutSnapshot: undefined,
      });
      return;
    }

    const before = snapshot(layers, fileOverlay, get().layoutSnapshot);
    const nextLayers = { ...layers, overrides: nextOverrides };
    const after = snapshot(nextLayers, fileOverlay, get().layoutSnapshot);

    set({
      layers: nextLayers,
      loaded: rebuild(nextLayers, transient, portProvider),
      history: pushHistory(
        history,
        mergeKey === undefined ? { label, before, after } : { label, before, after, mergeKey },
      ),
      lastAction: label,
    });
  },

  editCircuit: (label, mutate) => {
    const { layers, transient, portProvider, history, fileOverlay } = get();
    const before = snapshot(layers, fileOverlay, get().layoutSnapshot);
    const nextLayers = { ...layers, circuit: mutate((layers.circuit ?? {}) as CircuitJson) };

    set({
      layers: nextLayers,
      loaded: rebuild(nextLayers, transient, portProvider),
      history: pushHistory(history, { label, before, after: snapshot(nextLayers, fileOverlay, undefined) }),
      layoutSnapshot: undefined,
      lastAction: label,
    });
  },

  editCircuitAt: async (label, mutate, layoutOps = []) => {
    const state = get();
    const { layers, transient, portProvider, history, fileOverlay, projectPath, baseRead } = state;
    const current = (layers.circuit ?? {}) as CircuitJson;
    const nextCircuit = mutate(current);

    const paths = state.isV2 && projectPath ? circuitPathsOf(projectPath, layers.project) : [];
    if (paths.length === 0 || !baseRead || !projectPath) {
      const before = snapshot(layers, fileOverlay, get().layoutSnapshot);
      const nextLayers = { ...layers, circuit: nextCircuit };
      set({
        layers: nextLayers,
        loaded: rebuild(nextLayers, transient, portProvider),
        history: pushHistory(history, { label, before, after: snapshot(nextLayers, fileOverlay, undefined) }),
        layoutSnapshot: undefined,
        lastAction: label,
      });
      return;
    }

    const nextDefinitions = new Map(nextCircuit.moduleDefinitions.map((d) => [d.moduleName, d]));
    const read = overlayReader(baseRead, fileOverlay);
    const nextOverlay = { ...fileOverlay };
    let changedFiles = 0;

    for (const path of paths) {
      const text = await read(path).catch(() => undefined);
      if (text === undefined) continue;
      const parsed = parseTolerant<CircuitJson>(text);
      if (!parsed.ok || !Array.isArray(parsed.value.moduleDefinitions)) continue;
      let changed = false;
      const moduleDefinitions = parsed.value.moduleDefinitions.map((definition) => {
        const replacement = nextDefinitions.get(definition.moduleName);
        if (!replacement || JSON.stringify(replacement) === JSON.stringify(definition)) return definition;
        changed = true;
        return replacement;
      });
      if (!changed) continue;
      nextOverlay[path] = `${JSON.stringify({ ...parsed.value, moduleDefinitions }, null, 2)}\n`;
      changedFiles++;
    }

    if (layoutOps.length > 0 && state.layoutFilePath) {
      const layoutText = await overlayReader(baseRead, nextOverlay)(state.layoutFilePath).catch(() => '{}');
      const parsedLayout = parseTolerant<Record<string, unknown>>(layoutText);
      const nextLayout = updateLayout(parsedLayout.ok ? parsedLayout.value : {}, layoutOps);
      nextOverlay[state.layoutFilePath] = `${JSON.stringify(nextLayout, null, 2)}\n`;
      changedFiles++;
    }

    if (changedFiles === 0) {
      set({ lastAction: `${label}: 編集対象の circuit source file が見つかりません` });
      return;
    }

    await rebuildFromOverlay(get, set, {
      label,
      nextOverlay,
      layers,
      transient,
      portProvider,
      history,
      projectPath,
      baseRead,
      layoutSnapshot: undefined,
    });
  },

  editDrawing: (label, mutate) => {
    const { layers, transient, portProvider, history, fileOverlay } = get();
    const before = snapshot(layers, fileOverlay, get().layoutSnapshot);
    const nextLayers = {
      ...layers,
      drawingDefaults: mutate((layers.drawingDefaults ?? {}) as DrawingJson),
    };

    set({
      layers: nextLayers,
      loaded: rebuild(nextLayers, transient, portProvider),
      history: pushHistory(history, { label, before, after: snapshot(nextLayers, fileOverlay, undefined) }),
      layoutSnapshot: undefined,
      lastAction: label,
    });
  },

  updateGuidesAt: async (label, guides) => {
    const state = get();
    if (!state.isV2 || !state.layoutFilePath || !state.baseRead || !state.projectPath) {
      state.editDrawing(label, (drawing) => ({ ...drawing, guides: [...guides] }));
      return;
    }
    const read = overlayReader(state.baseRead, state.fileOverlay);
    const text = await read(state.layoutFilePath).catch(() => '{}');
    const parsed = parseTolerant<Record<string, unknown>>(text);
    const base = parsed.ok ? parsed.value : {};
    const nextOverlay = {
      ...state.fileOverlay,
      [state.layoutFilePath]: `${JSON.stringify({ ...base, guides: [...guides] }, null, 2)}\n`,
    };
    await rebuildFromOverlay(get, set, {
      label,
      nextOverlay,
      layers: state.layers,
      transient: state.transient,
      portProvider: state.portProvider,
      history: state.history,
      projectPath: state.projectPath,
      baseRead: state.baseRead,
      layoutSnapshot: undefined,
    });
  },

  updateStyleAt: async (label, ops) => {
    const { isV2: v2, styleFilePath, baseRead, fileOverlay, layers, transient, portProvider, history, projectPath } =
      get();
    if (!v2 || !styleFilePath || !baseRead || !projectPath) {
      set({ lastAction: `${label}: 編集可能なv2 stylesheetがありません` });
      return;
    }

    const read = overlayReader(baseRead, fileOverlay);
    const currentText = await read(styleFilePath).catch(() => '');
    const result = updateStyle(currentText, ops);
    if (!result.ok) {
      set({ lastAction: `${label}: ${result.error.message}` });
      return;
    }

    const nextOverlay = { ...fileOverlay, [styleFilePath]: result.text };
    await rebuildFromOverlay(get, set, {
      label,
      nextOverlay,
      layers,
      transient,
      portProvider,
      history,
      projectPath,
      baseRead,
      layoutSnapshot: undefined,
    });
  },

  updateLayoutAt: async (label, ops) => {
    const { isV2: v2, layoutFilePath, baseRead, fileOverlay, layers, transient, portProvider, history, projectPath } =
      get();
    if (!v2 || !layoutFilePath || !baseRead || !projectPath) {
      set({ lastAction: `${label}: 編集可能なv2 layoutがありません` });
      return;
    }

    const read = overlayReader(baseRead, fileOverlay);
    const currentText = await read(layoutFilePath).catch(() => '{}');
    const parsed = parseTolerant<Record<string, unknown>>(currentText);
    const base = parsed.ok ? parsed.value : {};
    const nextLayout = updateLayout(base, ops);

    const nextOverlay = { ...fileOverlay, [layoutFilePath]: `${JSON.stringify(nextLayout, null, 2)}\n` };
    await rebuildFromOverlay(get, set, {
      label,
      nextOverlay,
      layers,
      transient,
      portProvider,
      history,
      projectPath,
      baseRead,
      layoutSnapshot: undefined,
    });
  },

  saveToDirectory: async () => {
    const { workspace, fileOverlay, openedRevision, readPaths, projectPath, portProvider, transient, lastValid } = get();
    if (!workspace || !projectPath) return { ok: false, error: 'no-workspace' };
    if (Object.keys(fileOverlay).length === 0) return { ok: true };

    // 11.F: 保存前に「開いた時点で実際に読んだファイル集合」の現在のディスク内容を
    // 比較する。MCP や他プロセスがその間に書き換えていたら、無言で上書きしない。
    if (openedRevision !== undefined) {
      const currentRevision = await workspace.getRevision(readPaths);
      if (currentRevision !== openedRevision) {
        set({ saveError: 'external-modification' });
        return { ok: false, error: 'external-modification' };
      }
    }

    const files = Object.entries(fileOverlay).map(([path, content]) => ({ path, content }));
    try {
      await workspace.writeMany(files);
    } catch (e) {
      // 11.G: 権限が失われた場合は write-failed と区別する。どちらの場合も
      // IndexedDB (autosave) へ黙ってフォールバックして "保存できた" ことにはしない —
      // fileOverlay はそのまま残るので、ユーザーは失敗を認識した上で再試行できる。
      const error = isPermissionError(e) ? 'permission-denied' : 'write-failed';
      set({ saveError: error });
      return { ok: false, error };
    }

    const read: FileReader = (p) => workspace.readText(p);
    const { loaded, readPaths: newReadPaths } = await loadWithRecording(projectPath, read, {
      portProvider,
      transient,
      lastValid,
    });
    const newRevision = await workspace.getRevision(newReadPaths);

    set({
      layers: {
        project: loaded.project,
        circuit: loaded.resolved.circuit,
        drawingDefaults: loaded.resolved.drawing,
        overrides: get().layers.overrides,
      },
      loaded,
      lastValid: loaded.usedFallback ? lastValid : loaded,
      fileOverlay: {},
      readPaths: newReadPaths,
      openedRevision: newRevision,
      saveError: undefined,
      lastAction: `保存した: ${files.map((f) => f.path).join(', ')}`,
    });
    return { ok: true };
  },

  recordLayoutHistory: (label, beforeLayout, afterLayout) => {
    const { history, layers, fileOverlay } = get();
    const before = snapshot(layers, fileOverlay, beforeLayout);
    const after = snapshot(layers, fileOverlay, afterLayout);
    set({
      history: pushHistory(history, { label, before, after, layoutBefore: beforeLayout, layoutAfter: afterLayout }),
      layoutSnapshot: afterLayout,
      lastAction: label,
    });
  },

  undo: async () => {
    const { history, layers, transient, portProvider, baseRead, projectPath } = get();
    const result = undoHistory(history);
    if (!result) return;

    const nextLayers = { ...layers, ...result.layers };
    const nextOverlay = result.layers.fileOverlay;
    if (get().isV2 && baseRead && projectPath) {
      await rebuildFromOverlay(get, set, {
        label: `元に戻す: ${result.label}`,
        nextOverlay,
        layers: nextLayers,
        transient,
        portProvider,
        history: result.history,
        layoutSnapshot: result.layout,
        projectPath,
        baseRead,
        skipHistoryPush: true,
      });
      return;
    }
    set({
      layers: nextLayers,
      loaded: rebuild(nextLayers, transient, portProvider),
      history: result.history,
      layoutSnapshot: result.layout,
      lastAction: `元に戻す: ${result.label}`,
    });
  },

  redo: async () => {
    const { history, layers, transient, portProvider, baseRead, projectPath } = get();
    const result = redoHistory(history);
    if (!result) return;

    const nextLayers = { ...layers, ...result.layers };
    const nextOverlay = result.layers.fileOverlay;
    if (get().isV2 && baseRead && projectPath) {
      await rebuildFromOverlay(get, set, {
        label: `やり直す: ${result.label}`,
        nextOverlay,
        layers: nextLayers,
        transient,
        portProvider,
        history: result.history,
        layoutSnapshot: result.layout,
        projectPath,
        baseRead,
        skipHistoryPush: true,
      });
      return;
    }
    set({
      layers: nextLayers,
      loaded: rebuild(nextLayers, transient, portProvider),
      history: result.history,
      layoutSnapshot: result.layout,
      lastAction: `やり直す: ${result.label}`,
    });
  },

  canUndo: () => canUndo(get().history),
  canRedo: () => canRedo(get().history),

  setTransient: (transient) => {
    const { layers, portProvider } = get();
    set({ transient, loaded: rebuild(layers, transient, portProvider) });
  },
}));

/**
 * `fileOverlay` を更新した上で `loadProject` を再実行し、state / history をまとめて反映する。
 * `updateStyleAt`/`updateLayoutAt`/`undo`/`redo` (workspace あり時) が共有する。
 * v2 の style/layout 変更は `drawingDefaults`/`layoutConstraints` の再コンパイルを伴うため、
 * `rebuild()` (in-memory layers だけの再構成) では反映できず、必ず `loadProject` をやり直す。
 */
async function rebuildFromOverlay(
  get: () => DocumentState,
  set: (partial: Partial<DocumentState>) => void,
  args: {
    label: string;
    nextOverlay: Record<string, string>;
    layers: DocumentLayers;
    transient: DocumentLayer;
    portProvider: SymbolPortProvider | undefined;
    history: History;
    projectPath: string;
    baseRead: FileReader;
    layoutSnapshot?: DiagramLayout;
    skipHistoryPush?: boolean;
  },
): Promise<void> {
  const read = overlayReader(args.baseRead, args.nextOverlay);
  const { lastValid } = get();
  const { loaded, readPaths } = await loadWithRecording(args.projectPath, read, {
    portProvider: args.portProvider,
    transient: args.transient,
    lastValid,
  });

  // Overlay-only files do not exist on disk yet. Excluding those paths from
  // the pre-save external-change baseline prevents a newly-created override
  // file from looking like an external modification before the first save.
  const revisionReadPaths: string[] = [];
  for (const path of readPaths) {
    if (!Object.prototype.hasOwnProperty.call(args.nextOverlay, path)) {
      revisionReadPaths.push(path);
      continue;
    }
    try {
      await args.baseRead(path);
      revisionReadPaths.push(path);
    } catch {
      // New overlay-only path; it will enter the revision set after save.
    }
  }

  const nextLayers: DocumentLayers = {
    ...args.layers,
    project: loaded.project,
    circuit: loaded.resolved.circuit,
    drawingDefaults: loaded.resolved.drawing,
  };

  const history = args.skipHistoryPush
    ? args.history
    : pushHistory(args.history, {
        label: args.label,
        before: snapshot(args.layers, get().fileOverlay, get().layoutSnapshot),
        after: snapshot(nextLayers, args.nextOverlay, get().layoutSnapshot),
      });

  set({
    layers: nextLayers,
    loaded,
    lastValid: loaded.usedFallback ? lastValid : loaded,
    fileOverlay: args.nextOverlay,
    readPaths: revisionReadPaths,
    history,
    layoutSnapshot: args.layoutSnapshot,
    lastAction: args.label,
  });
}
