/**
 * 画面のルート。ハッシュで2画面を切り替える。
 *
 *   #/          回路図 Canvas + 階層 / Problems / Status
 *   #/catalog   シンボル一覧。仕様書 §6 の目視照合用
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';

import { useDocumentStore } from '../state/documentStore';
import { useUiPrefs } from '../state/uiPrefs';
import { Splitter } from './Splitter';
import { SAMPLES, sampleReader } from '../core/io/sampleReader';
import { useProjectWorkspace } from './useProjectWorkspace';
import { registerBuiltinSymbols } from '../core/symbols/defs';
import { createPortProvider } from '../core/symbols/registry';
import { resolveSymbolStyle } from '../core/symbols/style';
import { useCanvasInteraction, type HierarchyDropTarget } from '../interaction/useCanvasInteraction';
import { isTextEntryTarget } from '../interaction/bindings';
import { positionConstraint, sizeConstraint, upsertConstraint } from '../interaction/symbolEdits';
import type { DetailLevel, DrawingAnnotationJson, GuideJson, Point, Rect, SymbolJson } from '../core/model/types';
import { parseStylesheet } from '../core/style/parser';
import type { StyleUpdateOp } from '../core/document/styleMutation';
import { locateAllInSource, type SourceRange } from '../core/io/sourceLocate';
import type { DiagramLayout, LayoutNode } from '../core/layout/types';
import { Canvas } from './Canvas';
import { StatusBar } from './StatusBar';
import { CatalogPage } from './CatalogPage';
import { SymbolEditorPage, SymbolFileLoader } from './SymbolEditorPage';
import { Ribbon } from './Ribbon';
import { SidePanelTabs } from './SidePanelTabs';
import { SampleGallery } from './SampleGallery';
import { CreateProjectDialog } from './CreateProjectDialog';
// Monaco は重い (bundle の大半を占める)。JSON パネルを開いたときだけ読み込む
const JsonEditorPanel = lazy(() =>
  import('./JsonEditor').then((m) => ({ default: m.JsonEditorPanel })),
);
import type { EntityKey, JsonEditorPanelHandle } from './JsonEditor';
import { exportSvg } from '../core/io/svgExport';
import { saveFile } from '../core/io/fileSystem';
import { parseTolerant } from '../core/schema/tolerantParse';
import { AUTOSAVE_KEY, createAutosaver, createStore } from '../core/io/persist';
import type { SchemaName } from '../core/schema/validate';
import type { CircuitJson, DrawingJson } from '../core/model/types';
import { useDiagramLayout } from './useDiagramLayout';
import { buildRenderScene } from '../core/layout/renderScene';
import { getRoutingCoverage, getRoutingApplicationRate } from '../core/routing/orthogonal';
import { DebugOverlay } from '../render/DebugOverlay';
import { insertSymbolMutator, type InsertSymbolSpec } from '../interaction/symbolInsert';
import { addJunctionMutator, moveJunctionMutator } from '../interaction/junctionEdit';
import { addManualWaypointMutator, setNetArrowMutator } from '../interaction/manualRoute';
import { groupDrawingObjects, ungroupDrawingObject } from '../core/model/drawingGroups';
import { moveSymbolsToModule, validateHierarchyMove } from '../interaction/hierarchyMove';
import { connectPortsMutator, validateConnection, type ConnectionPort } from '../interaction/connection';
import { registerCustomDefinition } from '../core/symbols/customRegistry';
import { parseSymbolDefinition, parseSymbolLibrary, SYMBOL_LIBRARY_STORAGE_KEY } from '../core/symbolLibrary/storage';
import { addGuide, moveGuide, removeGuide } from '../interaction/guides';
import { checkAtomicLayerChange } from '../core/editing/layerPolicy';
import { repeatSymbolMutator } from '../interaction/symbolArray';
import { createPortArrayMutator } from '../interaction/portArray';
import '../types/debug';

registerBuiltinSymbols();

type Route = 'document' | 'catalog' | 'symbol-editor';

function currentRoute(): Route {
  if (window.location.hash.startsWith('#/catalog')) return 'catalog';
  if (window.location.hash.startsWith('#/symbol-editor')) return 'symbol-editor';
  return 'document';
}

const EMPTY_RECT: Rect = { x: 0, y: 0, w: 100, h: 100 };
const EMPTY_FLAT: readonly LayoutNode[] = [];

export function App() {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => {
    const registerStored = () => { try { const library = localStorage.getItem(SYMBOL_LIBRARY_STORAGE_KEY); if (library) { parseSymbolLibrary(library).forEach(registerCustomDefinition); } else { const raw = localStorage.getItem('semiconductor-symbol-editor-definition'); if (raw) registerCustomDefinition(parseSymbolDefinition(raw)); } } catch { /* User Library is optional; malformed data is handled by Symbol Editor. */ } };
    registerStored();
    window.addEventListener('symbol-definition-saved', registerStored);
    return () => window.removeEventListener('symbol-definition-saved', registerStored);
  }, []);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const clipboardRef = useRef<Array<{ symbol: SymbolJson; layerId?: string }>>([]);
  const [connectionSource, setConnectionSource] = useState<ConnectionPort | undefined>();
  const pendingConnectionRef = useRef<{ port: ConnectionPort; pointerId: number; dragging: boolean; sourcePoint?: Point } | undefined>(undefined);
  const [connectionPreview, setConnectionPreview] = useState<{ source: Point; target: Point } | undefined>(undefined);
  const pendingModulePortRef = useRef<{ endpoint: string; moduleName: string; pointerId: number; start: Point; current: Point } | undefined>(undefined);
  const pendingNetLabelRef = useRef<{ netId: string; labelId: string; pointerId: number; point?: Point } | undefined>(undefined);
  const pendingAnnotationRef = useRef<{ annotationId: string; pointerId: number; start: Point; current: Point } | undefined>(undefined);
  const pendingShapeRef = useRef<{ shapeId: string; pointerId: number; start: Point } | undefined>(undefined);
  const [shapeDragPreview, setShapeDragPreview] = useState<{ id: string; dx: number; dy: number } | undefined>(undefined);
  const pendingAssetRef = useRef<{ assetId: string; pointerId: number; start: Point } | undefined>(undefined);
  const [assetDragPreview, setAssetDragPreview] = useState<{ id: string; dx: number; dy: number } | undefined>(undefined);
  const [modulePortPreview, setModulePortPreview] = useState<Point | undefined>(undefined);
  const [hierarchyDrag, setHierarchyDrag] = useState<{
    ids: readonly string[];
    targetModuleName?: string;
    valid?: boolean;
    message?: string;
  }>({ ids: [] });
  const [hierarchyNotice, setHierarchyNotice] = useState<string | undefined>(undefined);
  /** R7: dev-only debug overlay (keepout/port normal可視化)。Alt+G で切替。 */
  const [showDebugOverlay, setShowDebugOverlay] = useState(false);
  /** PRJ-1: 新規プロジェクト作成ダイアログの表示状態 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §11.3)。 */
  const [showCreateProjectDialog, setShowCreateProjectDialog] = useState(false);
  const [isCreatingProject, setIsCreatingProject] = useState(false);

  // 階層ナビゲーションの状態 (仕様書 §5.1, §5.2)
  const [detailLevel, _setDetailLevel] = useState<DetailLevel>('rtl');
  /**
   * ドリルダウンの現在地と Back/Forward 履歴 (仕様書 §5.1 階層GUI拡張)。
   * ブラウザ履歴と同じ形: past は現在より前に居た場所、future は back した後に
   * forward で戻れる場所。新規ドリルダウンは future を破棄する。
   * 3つを1つの state にまとめているのは、個別の useState だと
   * 相互参照する更新 (back で current/past/future を同時に動かす) が
   * setState の更新関数の入れ子越しでは正しく協調しないため。
   */
  const [drillNav, setDrillNav] = useState<{
    current: string | undefined;
    past: (string | undefined)[];
    future: (string | undefined)[];
  }>({ current: undefined, past: [], future: [] });
  /**
   * Instance path形式での現在地。
   * - undefined: topModuleを起点にする
   * - "soc_top": topModuleの直下のモジュール
   * - "soc_top/u_core": topModuleの下の u_core インスタンス内のモジュール
   * - "soc_top/u_core/u_dma": さらに階層を下る
   */
  const rootModule = drillNav.current;
  const setRootModule = useCallback((next: string | undefined) => {
    setDrillNav({ current: next, past: [], future: [] });
  }, []);
  const navigateRoot = useCallback((next: string | undefined) => {
    setDrillNav((nav) => {
      if (next === nav.current) return nav;
      return { current: next, past: [...nav.past, nav.current], future: [] };
    });
  }, []);
  const goBack = useCallback(() => {
    setDrillNav((nav) => {
      if (nav.past.length === 0) return nav;
      const prev = nav.past[nav.past.length - 1];
      return { current: prev, past: nav.past.slice(0, -1), future: [nav.current, ...nav.future] };
    });
  }, []);
  const goForward = useCallback(() => {
    setDrillNav((nav) => {
      if (nav.future.length === 0) return nav;
      const next = nav.future[0]!;
      return { current: next, past: [...nav.past, nav.current], future: nav.future.slice(1) };
    });
  }, []);
  const drillPast = drillNav.past;
  const drillFuture = drillNav.future;

  // Focus root: subtree filter (新規, 完全に独立した状態) - パス形式
  const [focusRoot, setFocusRoot] = useState<string | undefined>(undefined);

  const [presentationOverrides, setPresentationOverrides] = useState<Record<string, string>>({});
  const editorMode = useUiPrefs((s) => s.editorMode);
  const setEditorMode = useUiPrefs((s) => s.setEditorMode);
  const showSidePanel = useUiPrefs((s) => s.showSidePanel);
  const toggleShowSidePanel = useUiPrefs((s) => s.toggleShowSidePanel);
  const jsonPanelWidth = useUiPrefs((s) => s.jsonPanelWidth);
  const setJsonPanelWidth = useUiPrefs((s) => s.setJsonPanelWidth);
  const resetJsonPanelWidth = useUiPrefs((s) => s.resetJsonPanelWidth);
  const sidePanelWidth = useUiPrefs((s) => s.sidePanelWidth);
  const setSidePanelWidth = useUiPrefs((s) => s.setSidePanelWidth);
  const resetSidePanelWidth = useUiPrefs((s) => s.resetSidePanelWidth);
  /** Tab で一時的に両パネルを隠しているか。表示状態そのものは変えずに上書きする。 */
  const [panelsHiddenByTab, setPanelsHiddenByTab] = useState(false);
  const openEditorMode = useCallback((mode: 'json' | 'css') => {
    setPanelsHiddenByTab(false);
    setEditorMode(mode);
  }, [setEditorMode]);
  /** 図形 ⇄ JSON ナビゲーション。ツールバーと設定の両方から切り替えられる。 */
  const [sourceNavEnabled, setSourceNavEnabled] = useState(true);
  const [navNotice, setNavNotice] = useState<string | undefined>(undefined);
  /** CSS エディタの表示用テキスト (workspace から読み込んだもの、またはメモリから復元したもの)。 */
  const [cssText, setCssText] = useState<string | undefined>(undefined);
  /** CSS エディタのパースエラー。 */
  const [cssParseErrors, setCssParseErrors] = useState<{ line: number; message: string }[]>([]);
  const [viewPrefs, setViewPrefs] = useState({ showGrid: true, snapToGrid: true, showGuides: true, snapToGuides: true, showRulers: false });
  const [guides, setGuides] = useState<GuideJson[]>([]);
  /** CSS エディタのローカル編集フラグ。ユーザーの入力後、次のコミット値変更を無視するために使う (JsonEditor と同じパターン)。 */
  const localCssRef = useRef(false);;

  const loaded = useDocumentStore((s) => s.loaded);
  const loading = useDocumentStore((s) => s.loading);
  const open = useDocumentStore((s) => s.open);
  const setPortProvider = useDocumentStore((s) => s.setPortProvider);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);
  const history = useDocumentStore((s) => s.history);
  const layoutSnapshot = useDocumentStore((s) => s.layoutSnapshot);
  const recordLayoutHistory = useDocumentStore((s) => s.recordLayoutHistory);
  const layers = useDocumentStore((s) => s.layers);
  const editCircuitAt = useDocumentStore((s) => s.editCircuitAt);
  const editDrawing = useDocumentStore((s) => s.editDrawing);
  const updateGuidesAt = useDocumentStore((s) => s.updateGuidesAt);
  const edit = useDocumentStore((s) => s.edit);
  const updateLayoutAt = useDocumentStore((s) => s.updateLayoutAt);
  const updateStyleAt = useDocumentStore((s) => s.updateStyleAt);
  const isV2 = useDocumentStore((s) => s.isV2);
  const layoutFilePath = useDocumentStore((s) => s.layoutFilePath);
  const styleFilePath = useDocumentStore((s) => s.styleFilePath);
  const fileOverlay = useDocumentStore((s) => s.fileOverlay);
  const projectWorkspace = useProjectWorkspace();

  /**
   * Instance pathを module nameへ解決する。
   * path="soc_top/u_core/u_dma" → その最終的なモジュール定義名を返す
   * 裸のモジュール名 (e.g., "core") も受け取る場合があり、その場合はそのまま返す
   */
  const resolveModuleNameFromInstancePath = useCallback(
    (path: string): string => {
      if (!loaded) return path;
      if (!path) return loaded.model.topModule;

      const segments = path.split('/');

      // 最初のセグメントがtopModuleでない場合、裸のモジュール名として返す
      // (パスではなく、ProblemsPanel など他のソースから来た裸の名前)
      if (segments.length === 1 && segments[0] !== loaded.model.topModule) {
        return segments[0]!;
      }

      // topModuleからスタート
      if (segments[0] !== loaded.model.topModule) {
        return segments[0] ?? loaded.model.topModule;
      }

      let currentModuleName = loaded.model.topModule;

      for (let i = 1; i < segments.length; i++) {
        const instanceName = segments[i]!;
        const module = loaded.model.modules.get(currentModuleName);
        if (!module) break;

        // symbolsByInstanceName がある場合はそれを使う (効率的)
        const symbol = module.symbolsByInstanceName?.get(instanceName) ??
          module.symbols.find((s) => s.instanceName === instanceName);

        if (!symbol?.moduleName) break;
        currentModuleName = symbol.moduleName;
      }
      return currentModuleName;
    },
    [loaded],
  );

  // layoutOptions に渡すrootModuleは常に bare module name である必要がある
  // (layout.ts は model.modules.get(rootName) する)
  const resolvedLayoutRootModule = rootModule ? resolveModuleNameFromInstancePath(rootModule) : undefined;

  const layoutOptions = useMemo(
    () => ({ detailLevel, presentationOverrides, ...(resolvedLayoutRootModule ? { rootModule: resolvedLayoutRootModule } : {}) }),
    [detailLevel, presentationOverrides, resolvedLayoutRootModule],
  );
  const onRerouteHistory = useCallback(
    (before: DiagramLayout, after: DiagramLayout) => {
      recordLayoutHistory('配線再計算', before, after);
    },
    [recordLayoutHistory],
  );
  /**
   * R6: drag/resize commit の直前に true をセットし、ELK 再配置をスキップさせる
   * one-shot フラグ。`onMoveSymbols`/`onResizeSymbol` だけがセットする
   * (それ以外の編集経路は既定でこのフラグに触れないため、安全側 = ELK が
   * 通常通り走る側に倒れる)。
   *
   * @see R6_INTERACTION_SEPARATION_DESIGN.md
   */
  const positionalEditRef = useRef(false);
  const positionalUndoPending = useRef(false);
  const [, forceLayoutRestoreRender] = useState(0);
  const resizeUndoLayoutRef = useRef<NonNullable<ReturnType<typeof useDiagramLayout>>['layout']>(undefined);
  const undoWithLayoutPreservation = useCallback(() => {
    if (positionalUndoPending.current) {
      positionalEditRef.current = true;
      if (resizeUndoLayoutRef.current) {
        layoutRestoreRef.current = resizeUndoLayoutRef.current;
        resizeUndoLayoutRef.current = undefined;
        forceLayoutRestoreRender((value) => value + 1);
      }
      positionalUndoPending.current = false;
    }
    void undo();
  }, [forceLayoutRestoreRender, undo]);
  const layoutRestoreRef = useRef<NonNullable<ReturnType<typeof useDiagramLayout>>['layout']>(undefined);
  const diagram = useDiagramLayout(loaded, layoutOptions, positionalEditRef, layoutRestoreRef, layoutSnapshot, onRerouteHistory);

  useEffect(() => {
    const drawing = loaded?.resolved.drawing;
    if (!drawing) return;
    setViewPrefs({
      showGrid: drawing.view?.showGrid !== false,
      snapToGrid: drawing.view?.snapToGrid ?? drawing.canvas?.snap !== false,
      showGuides: drawing.view?.showGuides !== false,
      snapToGuides: drawing.view?.snapToGuides !== false,
      showRulers: drawing.view?.showRulers === true,
    });
    setGuides(Array.isArray(drawing.guides) ? drawing.guides : []);
  }, [loaded]);

  const updateViewPref = useCallback((key: keyof typeof viewPrefs) => {
    setViewPrefs((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const updateGuides = useCallback((label: string, next: GuideJson[]) => {
    setGuides(next);
    if (isV2) void updateGuidesAt(label, next);
    else editDrawing(label, (drawing) => ({ ...drawing, guides: next }));
  }, [editDrawing, isV2, updateGuidesAt]);

  const addHorizontalGuide = useCallback(() => updateGuides('水平ガイド追加', addGuide(guides, 'horizontal', (diagram?.layout?.size.h ?? 200) / 2)), [diagram?.layout?.size.h, guides, updateGuides]);
  const addVerticalGuide = useCallback(() => updateGuides('垂直ガイド追加', addGuide(guides, 'vertical', (diagram?.layout?.size.w ?? 200) / 2)), [diagram?.layout?.size.w, guides, updateGuides]);
  const deleteAllGuides = useCallback(() => updateGuides('ガイドをすべて削除', []), [updateGuides]);
  const deleteGuide = useCallback((id: string) => updateGuides('ガイド削除', removeGuide(guides, id)), [guides, updateGuides]);
  const movePersistentGuide = useCallback((id: string, position: number) => updateGuides('ガイド移動', moveGuide(guides, id, position)), [guides, updateGuides]);

  const canvasSettings = useMemo(() => diagram ? { ...diagram.settings, view: viewPrefs, guides } : undefined, [diagram, guides, viewPrefs]);

  const effectiveRoot = resolvedLayoutRootModule ?? loaded?.model.topModule ?? '';

  // 現在の hierarchy の親を取得する。Instance path から1つ上の階層へ戻る
  const goToParent = useCallback(() => {
    if (!loaded || !rootModule || rootModule === loaded.model.topModule) return;
    const segments = rootModule.split('/');
    if (segments.length <= 1) return; // すでに最上位
    navigateRoot(segments.slice(0, -1).join('/'));
  }, [loaded, rootModule, navigateRoot]);

  const contentRect = useMemo<Rect>(
    () =>
      diagram?.layout
        ? { x: 0, y: 0, w: diagram.layout.size.w, h: diagram.layout.size.h }
        : EMPTY_RECT,
    [diagram?.layout],
  );

  const selectionRects = useMemo<Rect[]>(() => {
    if (!diagram?.layout) return [];
    return diagram.layout.flat.filter((n) => selection.has(n.id)).map((n) => n.rect);
  }, [diagram?.layout, selection]);

  const clearSelection = useCallback(() => setSelection(new Set()), []);

  /**
   * `.workspace` の grid-template-columns。Splitter でドラッグした幅を反映する。
   * 列順は Canvas / (Splitter + JSON) / (Splitter + 右パネル)。CSS 側の
   * `workspace--with-editor`/`--with-side` クラスは可視性の他の見た目 (背景等) 用に残す。
   */
  const workspaceColumns = useMemo(() => {
    const showEditor = editorMode !== 'none' && !panelsHiddenByTab;
    const showSide = showSidePanel && !panelsHiddenByTab;
    const cols = ['1fr'];
    if (showEditor) cols.push('6px', `${jsonPanelWidth}px`);
    if (showSide) cols.push('6px', `${sidePanelWidth}px`);
    return cols.join(' ');
  }, [editorMode, showSidePanel, panelsHiddenByTab, jsonPanelWidth, sidePanelWidth]);

  const flat = diagram?.layout?.flat ?? EMPTY_FLAT;
  const selectedStyle = useMemo(() => {
    if (selection.size !== 1) return undefined;
    const id = [...selection][0]!;
    const shape = loaded?.resolved.drawing.shapes?.find((item) => item.id === id);
    if (shape) return { fill: shape.fill, stroke: shape.stroke, strokeWidth: shape.strokeWidth, strokeDasharray: shape.dash };
    const raw = loaded?.resolved.drawing.symbolOverrides?.[id];
    if (!raw) return undefined;
    return {
      fill: typeof raw.fill === 'string' ? raw.fill : undefined,
      stroke: typeof raw.stroke === 'string' ? raw.stroke : undefined,
      strokeWidth: typeof raw.strokeWidth === 'number' ? raw.strokeWidth : undefined,
      strokeDasharray: typeof raw.strokeDasharray === 'string' ? raw.strokeDasharray : undefined,
    };
  }, [loaded?.resolved.drawing.shapes, loaded?.resolved.drawing.symbolOverrides, selection]);

  const onSelectionReplace = useCallback((ids: string[]) => setSelection(new Set(ids)), []);

  /**
   * Insert Ribbon: 現在表示中のModule (`effectiveRoot`) へ新規Symbolを追加する。
   * 位置は与えない — net未接続のSymbolは`layoutModule()`が自動的に
   * 決定論的に配置する (src/interaction/symbolInsert.ts のコメント参照)。
   * source-backed な circuit.json の編集なので `editCircuitAt` を使う。
   */
  const onInsertSymbol = useCallback(
    (spec: InsertSymbolSpec) => {
      if (!effectiveRoot) return;
      if (spec.type === 'custom' && spec.variant) {
        try { const raw = localStorage.getItem('semiconductor-symbol-editor-definition'); if (raw) registerCustomDefinition(parseSymbolDefinition(raw)); } catch { setHierarchyNotice('Custom Symbolを読み込めません'); return; }
      }
      void editCircuitAt(`挿入: ${spec.shortName}`, insertSymbolMutator(effectiveRoot, spec));
    },
    [editCircuitAt, effectiveRoot],
  );

  const onInsertAnnotation = useCallback(() => {
    editDrawing('自由テキスト挿入', (drawing) => {
      const labels = drawing.labels ?? [];
      const id = `annotation_${Date.now()}`;
      const activeLayerId = drawing.activeLayerId ?? 'default';
      const annotation: DrawingAnnotationJson = {
        id,
        layerId: activeLayerId,
        text: '新しい注記',
        geometry: { x: 120, y: 120, width: 180, height: 44 },
        fontSize: 16,
        textColor: '#1f2937',
        textAlign: 'left',
        verticalAlign: 'top',
      };
      return { ...drawing, labels: [...labels, annotation] };
    });
  }, [editDrawing]);

  const onAnnotationDoubleClick = useCallback((annotationId: string) => {
    const annotation = (layers.drawingDefaults as DrawingJson | undefined)?.labels?.find((item) => item.id === annotationId);
    if (!annotation) return;
    const nextText = window.prompt('注記を編集', annotation.text ?? '');
    if (nextText === null || nextText === annotation.text) return;
    editDrawing('自由テキスト編集', (drawing) => ({
      ...drawing,
      labels: (drawing.labels ?? []).map((item) => item.id === annotationId ? { ...item, text: nextText } : item),
    }));
  }, [editDrawing, layers.drawingDefaults]);

  const onInsertAsset = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/svg+xml,image/png,image/jpeg,image/webp';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const source = typeof reader.result === 'string' ? reader.result : undefined;
        if (!source) return;
        editDrawing('画像/SVG挿入', (drawing) => ({
          ...drawing,
          assets: [...(drawing.assets ?? []), {
            id: `asset_${Date.now()}`,
            layerId: drawing.activeLayerId ?? 'default',
            source,
            mimeType: file.type,
            alt: file.name,
            geometry: { x: 120, y: 120, width: 160, height: 120 },
            preserveAspectRatio: true,
          }],
        }));
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }, [editDrawing]);

  const onInsertSharedBus = useCallback(() => {
    editDrawing('Shared Bus挿入', (drawing) => ({
      ...drawing,
      sharedBuses: [...(drawing.sharedBuses ?? []), {
        id: `shared_bus_${Date.now()}`,
        layerId: drawing.activeLayerId ?? 'default',
        geometry: { x: 120, y: 260, width: 520, height: 24 },
        orientation: 'horizontal',
        stroke: '#2563eb',
        strokeWidth: 6,
        label: 'AHB',
        widthLabel: '64-bit',
        arrow: 'end',
        taps: [],
      }],
    }));
  }, [editDrawing]);

  const onInsertStageSpan = useCallback(() => {
    editDrawing('Stage Span挿入', (drawing) => ({
      ...drawing,
      labels: [...(drawing.labels ?? []), {
        id: `stage_span_${Date.now()}`,
        kind: 'span',
        layerId: drawing.activeLayerId ?? 'default',
        text: 'Stage 1',
        geometry: { x: 120, y: 80, width: 220, height: 24 },
        end: { x: 340, y: 80 },
        arrow: 'both',
        lineColor: '#2563eb',
        lineWidth: 1.5,
        fontSize: 12,
        textColor: '#2563eb',
        textAlign: 'center',
        verticalAlign: 'bottom',
      }],
    }));
  }, [editDrawing]);

  const onInsertShape = useCallback(() => {
    editDrawing('Shape挿入', (drawing) => ({
      ...drawing,
      shapes: [...(drawing.shapes ?? []), {
        id: `shape_${Date.now()}`,
        layerId: drawing.activeLayerId ?? 'default',
        shape: 'rounded-rectangle',
        geometry: { x: 120, y: 360, width: 220, height: 90 },
        fill: '#dbeafe',
        fillOpacity: 1,
        stroke: '#2563eb',
        strokeWidth: 1.5,
        radius: 10,
        text: '新しいShape',
        textColor: '#1f2937',
        fontSize: 14,
      }],
    }));
  }, [editDrawing]);

  const onInsertStack = useCallback(() => {
    editDrawing('Stack挿入', (drawing) => {
      const shapeId = `stack-card-${Date.now()}`;
      return {
        ...drawing,
        shapes: [...(drawing.shapes ?? []), { id: shapeId, layerId: drawing.activeLayerId ?? 'default', shape: 'rounded-rectangle', geometry: { x: 420, y: 360, width: 180, height: 90 }, fill: '#dcfce7', stroke: '#166534', strokeWidth: 1.5, radius: 8, text: 'Line Card', textColor: '#14532d', fontSize: 14 }],
        stacks: [...(drawing.stacks ?? []), { id: `stack-${Date.now()}`, ownerId: shapeId, count: 4, visibleBackCopies: 3, offsetX: 14, offsetY: 10, label: 'x4', layerId: drawing.activeLayerId ?? 'default' }],
      };
    });
  }, [editDrawing]);

  const onInsertStructuredBlock = useCallback(() => {
    editDrawing('Structured Block挿入', (drawing) => ({
      ...drawing,
      structuredBlocks: [...(drawing.structuredBlocks ?? []), {
        id: `structured_${Date.now()}`,
        layerId: drawing.activeLayerId ?? 'default',
        geometry: { x: 120, y: 480, width: 280, height: 150 },
        rows: 4,
        columns: 1,
        title: 'Structured Block',
        fill: '#f8fafc',
        stroke: '#334155',
        strokeWidth: 1.5,
        radius: 8,
        padding: 8,
        cells: [
          { row: 0, column: 0, text: 'Row 1' },
          { row: 1, column: 0, text: 'Row 2' },
          { row: 2, column: 0, text: 'Row 3' },
          { row: 3, column: 0, text: 'Row 4' },
        ],
      }],
    }));
  }, [editDrawing]);

  const onGroup = useCallback(() => {
    const ids = [...selection];
    if (ids.length === 0) return;
    editDrawing('Presentation Group化', (drawing) => groupDrawingObjects(drawing, `group_${Date.now()}`, ids, 'Presentation Group'));
  }, [editDrawing, selection]);

  const onUngroup = useCallback(() => {
    const selected = new Set(selection);
    const group = (layers.drawingDefaults as DrawingJson | undefined)?.groups?.find((candidate) => candidate.memberIds.some((id) => selected.has(id)));
    if (!group) return;
    editDrawing('Presentation Group解除', (drawing) => ungroupDrawingObject(drawing, group.id));
  }, [editDrawing, layers.drawingDefaults, selection]);

  const onRepeatArray = useCallback(() => {
    const selected = flat.find((node) => selection.has(node.id));
    if (!selected) return;
    const moduleName = selected.moduleName ?? effectiveRoot;
    if (!moduleName) return;
    const rows = Number(window.prompt('行数', '2'));
    const columns = Number(window.prompt('列数', '2'));
    const spacingX = Number(window.prompt('列間隔', '120'));
    const spacingY = Number(window.prompt('行間隔', '80'));
    if (![rows, columns, spacingX, spacingY].every(Number.isFinite) || rows < 1 || columns < 1) return;
    const pattern = window.prompt('名前パターン（{n}/{row}/{col}）', `${selected.instanceName}_{n}`) ?? undefined;
    void editCircuitAt('Symbol配列生成', repeatSymbolMutator({
      moduleName, templateId: selected.id, rows, columns, spacingX, spacingY, namePattern: pattern,
    }));
  }, [editCircuitAt, effectiveRoot, flat, selection]);

  const onCreatePortArray = useCallback(() => {
    const selected = flat.find((node) => selection.has(node.id));
    const moduleName = selected?.moduleName ?? effectiveRoot;
    if (!moduleName) return;
    const count = Number(window.prompt('Port数', '10'));
    if (!Number.isFinite(count) || count < 1) return;
    const side = (window.prompt('Side (left/right/top/bottom)', 'bottom') ?? 'bottom') as 'left' | 'right' | 'top' | 'bottom';
    if (!['left', 'right', 'top', 'bottom'].includes(side)) return;
    const direction = (window.prompt('Direction (input/output/inout)', 'output') ?? 'output') as 'input' | 'output' | 'inout';
    if (!['input', 'output', 'inout'].includes(direction)) return;
    const width = window.prompt('Width', '1') ?? '1';
    const pattern = window.prompt('名前パターン（{n}）', 'lane{n}') ?? 'lane{n}';
    const startIndex = Number(window.prompt('開始番号', '0'));
    if (!Number.isFinite(startIndex)) return;
    void editCircuitAt('Port配列生成', createPortArrayMutator({ moduleName, side, count, direction, width, namePattern: pattern, startIndex }));
  }, [editCircuitAt, effectiveRoot, flat, selection]);

  const onCopy = useCallback(() => {
    const placements = loaded?.resolved.drawing.symbolPlacements ?? [];
    const symbols = (loaded?.resolved.circuit.moduleDefinitions ?? []).flatMap((module) => module.symbols.filter((symbol) => selection.has(symbol.id)));
    clipboardRef.current = symbols.map((symbol) => ({
      symbol: structuredClone(symbol),
      layerId: placements.find((placement) => (placement.instanceId ?? placement.id) === symbol.id)?.layerId,
    }));
    if (symbols.length > 0) setHierarchyNotice(`${symbols.length}個のSymbolをコピーしました`);
  }, [loaded?.resolved.circuit.moduleDefinitions, loaded?.resolved.drawing.symbolPlacements, selection]);

  const onCut = useCallback(() => {
    onCopy();
    const selected = new Set(selection);
    if (selected.size === 0) return;
    void editCircuitAt('Symbol切り取り', (current) => ({
      ...current,
      moduleDefinitions: current.moduleDefinitions.map((module) => ({
        ...module,
        symbols: module.symbols.filter((symbol) => !selected.has(symbol.id)),
        nets: module.nets.map((net) => ({ ...net, endpoints: net.endpoints.filter((endpoint) => !selected.has(endpoint.split('.')[0] ?? '')) })).filter((net) => net.endpoints.length >= 2),
      })),
    }));
    setSelection(new Set());
  }, [editCircuitAt, onCopy, selection]);

  const onPaste = useCallback(() => {
    const source = clipboardRef.current;
    if (source.length === 0) return;
    const target = effectiveRoot;
    const activeLayerId = (layers.drawingDefaults as DrawingJson | undefined)?.activeLayerId ?? 'default';
    let pastedIds: string[] = [];
    void editCircuitAt('Symbol貼り付け', (current) => {
      const moduleIndex = current.moduleDefinitions.findIndex((module) => module.moduleName === target);
      if (moduleIndex < 0) return current;
      const module = current.moduleDefinitions[moduleIndex]!;
      const usedIds = new Set(current.moduleDefinitions.flatMap((item) => item.symbols.map((symbol) => symbol.id)));
      const usedNames = new Set(module.symbols.map((symbol) => symbol.instanceName));
      const pasted: SymbolJson[] = source.map(({ symbol }) => {
        let id = `${symbol.id}-copy`;
        let n = 2;
        while (usedIds.has(id)) id = `${symbol.id}-copy${n++}`;
        usedIds.add(id);
        let instanceName = `${symbol.instanceName}_copy`;
        n = 2;
        while (usedNames.has(instanceName)) instanceName = `${symbol.instanceName}_copy${n++}`;
        usedNames.add(instanceName);
        return { ...structuredClone(symbol), id, instanceName };
      });
      pastedIds = pasted.map((symbol) => symbol.id);
      const moduleDefinitions = [...current.moduleDefinitions];
      moduleDefinitions[moduleIndex] = { ...module, symbols: [...module.symbols, ...pasted] };
      return { ...current, moduleDefinitions };
    }).then(() => {
      // Drawing placementは回路Symbolとは別ファイルだが、既存Placementがある
      // 場合はPaste先のActive Layerへ明示的に移す。配置が未生成の形式では、
      // レイアウト側の通常生成を尊重してCircuitだけを更新する。
      if (pastedIds.length === 0) return;
      editDrawing('Paste symbols to active layer', (drawing) => {
        const placements = (drawing.symbolPlacements ?? []).map((placement) => pastedIds.includes(placement.instanceId ?? placement.id)
          ? { ...placement, layerId: activeLayerId }
          : placement);
        return { ...drawing, symbolPlacements: placements };
      });
    });
  }, [editCircuitAt, editDrawing, effectiveRoot, layers.drawingDefaults]);

  /**
   * net segment の右クリックで手動 Junction を追加する (JCT-1 の第一歩、
   * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §13.1)。ダブルクリックではなく右クリックに
   * しているのは、setPointerCapture の retarget で子要素の native dblclick が
   * 届かないため (このセッションで既に直した選択トグルのバグと同じ原因) —
   * hit-test は useCanvasInteraction 側で完結させ、moduleName は実際にその net が
   * 属する Module (effectiveRoot ではない。階層内部の net でも正しく効く)。
   */
  const onAddJunction = useCallback(
    (moduleName: string, netName: string, segment: number, t: number, at?: Point) => {
      void editCircuitAt(`Junction 追加: ${netName}`, addJunctionMutator(moduleName, netName, segment, t, at));
    },
    [editCircuitAt],
  );

  // Rendered polyline自身のSVG変換を使うため、viewBoxの余白やnested moduleの
  // transformに依存せず、右クリック位置を正確にsegment-relativeへ変換する。
  const onEdgeContextMenu = useCallback(
    (moduleName: string, netName: string, path: readonly Point[], event: MouseEvent<SVGPolylineElement>) => {
      event.preventDefault();
      const svg = event.currentTarget.ownerSVGElement;
      const ctm = svg?.getScreenCTM();
      if (!svg || !ctm || path.length < 2) return;
      if (event.shiftKey) {
        void editCircuitAt(`Net矢印設定: ${netName}`, setNetArrowMutator(moduleName || effectiveRoot, netName, 'end'));
        setHierarchyNotice(`Net矢印: ${netName}`);
        return;
      }
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const model = point.matrixTransform(ctm.inverse());
      let bestSegment = 0;
      let bestT = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let i = 0; i < path.length - 1; i += 1) {
        const a = path[i]!;
        const b = path[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lengthSquared = dx * dx + dy * dy;
        const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((model.x - a.x) * dx + (model.y - a.y) * dy) / lengthSquared));
        const distance = Math.hypot(model.x - (a.x + dx * t), model.y - (a.y + dy * t));
        if (distance < bestDistance) {
          bestDistance = distance;
          bestSegment = i;
          bestT = t;
        }
      }
      if (bestDistance <= 12) onAddJunction(moduleName || effectiveRoot, netName, bestSegment, bestT, { x: model.x, y: model.y });
    },
    [effectiveRoot, onAddJunction],
  );

  const onEdgeDoubleClick = useCallback((moduleName: string, netName: string, path: readonly Point[], event: MouseEvent<SVGPolylineElement>) => {
    event.preventDefault();
    const svg = event.currentTarget.ownerSVGElement;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm || path.length < 2) return;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const model = point.matrixTransform(ctm.inverse());
    let bestSegment = 0; let bestDistance = Number.POSITIVE_INFINITY; let bestPoint = path[0]!;
    for (let i = 0; i < path.length - 1; i += 1) {
      const a = path[i]!; const b = path[i + 1]!; const dx = b.x - a.x; const dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((model.x - a.x) * dx + (model.y - a.y) * dy) / lengthSquared));
      const candidate = { x: a.x + dx * t, y: a.y + dy * t }; const distance = Math.hypot(model.x - candidate.x, model.y - candidate.y);
      if (distance < bestDistance) { bestDistance = distance; bestSegment = i; bestPoint = candidate; }
    }
    if (bestDistance > 12) return;
    const grid = diagram?.settings.routingGrid ?? 5;
    const snapped = viewPrefs.snapToGrid ? { x: Math.round(bestPoint.x / grid) * grid, y: Math.round(bestPoint.y / grid) * grid } : bestPoint;
    void editCircuitAt(`Waypoint追加: ${netName}`, addManualWaypointMutator(moduleName || effectiveRoot, netName, bestSegment, snapped));
  }, [diagram?.settings.routingGrid, editCircuitAt, effectiveRoot, viewPrefs.snapToGrid]);

  /**
   * useCanvasInteraction の右クリック hit-test 用に、表示中の net segment を
   * (moduleName, netName, 最初の branch の polyline) の形でフラット化する。
   * segment-relative Junction の解決 (routing/orthogonal.ts の junctionPoint())
   * が各 net の最初の branch (paths[0]) しか見ないため、ここもそれだけを対象にする。
   */
  const edgeSegments = useMemo(
    () =>
      flat.flatMap((node) => {
        const moduleName = node.moduleName ?? (node.id.startsWith('$module:') ? node.instanceName : undefined);
        return moduleName && node.edges.length > 0
          ? node.edges
              .filter((edge) => edge.paths[0] && edge.paths[0].length >= 2)
              .map((edge) => ({ moduleName, netName: edge.net.name, path: edge.paths[0]! }))
          : [];
      }),
    [flat],
  );

  /**
   * 既存 Junction マーカーのドラッグ移動用ヒットテスト対象 (JCT-1 §13.2)。
   * 表示中の解決済み位置 (edge.junctions[].at) をそのままフラット化する
   * — moveJunctionMutator が書くのは絶対座標なので、ここでも同じ絶対座標を使う。
   */
  const junctionTargets = useMemo(
    () =>
      flat.flatMap((node) => {
        const moduleName = node.moduleName ?? (node.id.startsWith('$module:') ? node.instanceName : undefined);
        return moduleName && node.edges.length > 0
          ? node.edges.flatMap((edge) =>
              edge.junctions.map((j) => ({
                moduleName,
                netName: edge.net.name,
                junctionId: j.id,
                at: j.at,
              })),
            )
          : [];
      }),
    [flat],
  );

  /** Junction ドラッグ移動の確定値 (JCT-1 §13.2)。 */
  const onMoveJunction = useCallback(
    (moduleName: string, netName: string, junctionId: string, at: { x: number; y: number }) => {
      void editCircuitAt(`Junction 移動: ${netName}`, moveJunctionMutator(moduleName, netName, junctionId, at));
    },
    [editCircuitAt],
  );

  /**
   * v2 project は `layout.json` (Common Layout Mutation 経由) へ書く。v1 project は
   * 従来どおり `drawing.layoutConstraints` (override レイヤ) へ書く。
   * v2 で `drawing.layoutConstraints` に新規書き込みをするのは禁止 (Phase 11 §11.2/§11.C
   * — 監査で発覚した実バグ: 以前は v1/v2 を問わずここが常に `edit()`/layoutConstraints
   * を呼んでいた)。`isV2`/`layoutFilePath` は project を開いた時点で確定しており、
   * 操作のたびに揺らがない (§11.D)。
   */
  const onMoveSymbols = useCallback(
    (updates: readonly { id: string; x: number; y: number }[]) => {
      if (updates.length === 0) return;
      const drawing = layers.drawingDefaults as DrawingJson | undefined;
      const placements = drawing?.symbolPlacements ?? [];
      const layerResult = checkAtomicLayerChange(drawing?.layers ?? [], updates.map((update) => ({ objectId: update.id, layerId: placements.find((placement) => placement.instanceId === update.id || placement.id === update.id)?.layerId })));
      if (!layerResult.allowed) { setHierarchyNotice(`編集を拒否しました: ${layerResult.reason}`); return; }
      // R6: ELK 再配置をスキップさせる (drag commit は positional-only)。
      positionalEditRef.current = true;
      layoutRestoreRef.current = undefined;
      positionalUndoPending.current = true;
      if (isV2 && layoutFilePath) {
        void updateLayoutAt(
          '図形移動',
          updates.map((u) => ({ op: 'move' as const, entityId: u.id, x: u.x, y: u.y })),
        );
        return;
      }
      edit(
        '図形移動',
        (current) => updates.reduce((acc, u) => upsertConstraint(acc, positionConstraint(u.id, u.x, u.y)), current),
        `drag:move:${updates.map((u) => u.id).join(',')}`,
      );
    },
    [edit, isV2, layers.drawingDefaults, layoutFilePath, updateLayoutAt],
  );

  const onResizeSymbol = useCallback(
    (id: string, rect: Rect) => {
      const drawing = layers.drawingDefaults as DrawingJson | undefined;
      const placement = (drawing?.symbolPlacements ?? []).find((item) => item.instanceId === id || item.id === id);
      const layerResult = checkAtomicLayerChange(drawing?.layers ?? [], [{ objectId: id, layerId: placement?.layerId }]);
      if (!layerResult.allowed) { setHierarchyNotice(`編集を拒否しました: ${layerResult.reason}`); return; }
      // R6: ELK 再配置をスキップさせる (resize commit も positional-only)。
      positionalEditRef.current = true;
      layoutRestoreRef.current = undefined;
      if (!positionalUndoPending.current && diagram?.layout) {
        resizeUndoLayoutRef.current = diagram.layout;
      }
      positionalUndoPending.current = true;
      if (isV2 && layoutFilePath) {
        void updateLayoutAt('図形リサイズ', [{ op: 'resize', entityId: id, width: rect.w, height: rect.h }]);
        return;
      }
      edit(
        '図形リサイズ',
        (current) => upsertConstraint(current, sizeConstraint(id, rect.w, rect.h)),
        `drag:resize:${id}`,
      );
    },
    [diagram?.layout, edit, isV2, layers.drawingDefaults, layoutFilePath, updateLayoutAt],
  );

  const validateHierarchyTarget = useCallback(
    (ids: readonly string[], targetModuleName: string): { valid: boolean; message: string; ignore?: boolean } => {
      if (!layers.circuit) return { valid: false, message: '回路Documentがありません' };
      const result = validateHierarchyMove(layers.circuit as CircuitJson, ids, targetModuleName);
      return result.ok
        ? {
            valid: true,
            message: `Move ${ids.length} symbol${ids.length === 1 ? '' : 's'} to Definition ${targetModuleName}`,
          }
        : {
            valid: false,
            message: `Cannot move to ${targetModuleName}: ${result.error.message}`,
            ...(result.error.code === 'same-module' ? { ignore: true } : {}),
          };
    },
    [layers.circuit],
  );

  const resolveHierarchyDropTarget = useCallback((clientX: number, clientY: number): HierarchyDropTarget | undefined => {
    const element = document.elementFromPoint(clientX, clientY);
    const row = element?.closest<HTMLElement>('[data-module-drop-target]');
    const targetModuleName = row?.dataset['moduleDropTarget'];
    if (!row || !targetModuleName) return undefined;
    return {
      targetModuleName,
      label: row.dataset['moduleDropLabel'] ?? targetModuleName,
    };
  }, []);

  const updateHierarchyDragTarget = useCallback(
    (ids: readonly string[], targetModuleName: string) => {
      const validation = validateHierarchyTarget(ids, targetModuleName);
      setHierarchyDrag({ ids: [...ids], targetModuleName, valid: validation.valid, message: validation.message });
      setHierarchyNotice(validation.message);
    },
    [validateHierarchyTarget],
  );

  const finishHierarchyDrag = useCallback(() => {
    setHierarchyDrag({ ids: [] });
  }, []);

  const commitHierarchyMove = useCallback(
    (ids: readonly string[], targetModuleName: string, positions?: readonly { id: string; x: number; y: number }[]) => {
      if (!layers.circuit) return;
      const result = moveSymbolsToModule(layers.circuit as CircuitJson, ids, targetModuleName);
      if (!result.ok) {
        const message = `Cannot move to ${targetModuleName}: ${result.error.message}`;
        setHierarchyNotice(message);
        setHierarchyDrag({ ids: [...ids], targetModuleName, valid: false, message });
        return;
      }
      const movedIds = [...result.plan.symbolIds];
      void editCircuitAt(
        `階層移動: ${movedIds.length}件 → ${targetModuleName} Definition`,
        (current) => {
          const latest = moveSymbolsToModule(current, movedIds, targetModuleName);
          return latest.ok ? latest.circuit : current;
        },
        positions?.map((position) => ({
          op: 'move' as const,
          entityId: position.id,
          x: position.x,
          y: position.y,
        })),
      );
      setSelection(new Set(movedIds));
      setHierarchyNotice(`Moved ${movedIds.length} symbol${movedIds.length === 1 ? '' : 's'} to Definition ${targetModuleName}`);
      finishHierarchyDrag();
    },
    [editCircuitAt, finishHierarchyDrag, layers.circuit],
  );

  const interaction = useCanvasInteraction({
    profile: loaded?.resolved.drawing.inputProfile,
    contentRect,
    viewIdentity: `${loaded?.model.topModule ?? ''}:${rootModule ?? ''}:${isV2 ? 'v2' : 'v1'}`,
    selectionRects,
    undo: undoWithLayoutPreservation,
    redo,
    clearSelection,
    flat,
    marqueeTargets: diagram?.layout?.root.children,
    selection,
    onSelectionReplace,
    onMoveSymbols,
    onResizeSymbol,
    edgeSegments,
    onAddJunction,
    junctionTargets,
    onMoveJunction,
    onMoveGuide: movePersistentGuide,
    onMarqueeFeedback: (feedback) => {
      if (!feedback) {
        setHierarchyNotice(undefined);
        return;
      }
      setHierarchyNotice(`${feedback.mode === 'window' ? 'Window' : 'Crossing'} Select: ${feedback.count} symbols`);
    },
    placementGrid: diagram?.settings.placementGrid,
    snapToGrid: viewPrefs.snapToGrid,
    guides,
    snapToGuides: viewPrefs.snapToGuides,
    resolveHierarchyDropTarget,
    validateHierarchyDrop: validateHierarchyTarget,
    onHierarchyDrop: commitHierarchyMove,
    onHierarchyDragFeedback: (feedback, ids) => {
      if (!feedback) {
        finishHierarchyDrag();
        return;
      }
      setHierarchyDrag({
        ids: [...ids],
        targetModuleName: feedback.targetModuleName,
        valid: feedback.valid,
        message: feedback.message,
      });
      setHierarchyNotice(feedback.message);
    },
  });

  const onPortClick = useCallback((port: ConnectionPort) => {
    if (interaction.tool !== 'connect') return;
    if (!connectionSource) {
      setConnectionSource(port);
      setHierarchyNotice(`接続元: ${port.endpoint}`);
      return;
    }
    const result = validateConnection(connectionSource, port);
    if (!result.ok) {
      setHierarchyNotice(`接続不可: ${result.reason}`);
      return;
    }
    void editCircuitAt(`接続: ${connectionSource.endpoint} → ${port.endpoint}`, connectPortsMutator(connectionSource, port));
    setConnectionSource(undefined);
    setHierarchyNotice(`接続完了: ${connectionSource.endpoint} → ${port.endpoint}`);
  }, [connectionSource, editCircuitAt, interaction.tool]);

  const onPortPointerDown = useCallback((port: ConnectionPort, pointerId: number, point?: Point) => {
    if (interaction.tool !== 'connect') return;
    pendingConnectionRef.current = { port, pointerId, dragging: false, sourcePoint: point };
    setConnectionPreview(undefined);
  }, [interaction.tool]);

  const onPortPointerMove = useCallback((pointerId: number, point?: Point, port?: ConnectionPort) => {
    const pending = pendingConnectionRef.current;
    if (pending?.pointerId === pointerId) {
      pending.dragging = true;
      if (pending.sourcePoint && point) setConnectionPreview({ source: pending.sourcePoint, target: point });
      if (port) {
        const result = validateConnection(pending.port, port);
        setHierarchyNotice(result.ok ? `接続可能: ${port.endpoint}` : `接続不可: ${result.reason}`);
      } else {
        setHierarchyNotice(`接続中: ${pending.port.endpoint}`);
      }
    }
  }, []);

  const onPortPointerUp = useCallback((port: ConnectionPort, pointerId: number) => {
    const pending = pendingConnectionRef.current;
    if (!pending || pending.pointerId !== pointerId) return;
    pendingConnectionRef.current = undefined;
    setConnectionPreview(undefined);
    if (!pending.dragging) {
      // 従来のクリック/クリック操作はそのまま維持する。
      onPortClick(port);
      return;
    }
    if (interaction.tool !== 'connect') return;
    const result = validateConnection(pending.port, port);
    if (!result.ok) {
      setHierarchyNotice(`接続不可: ${result.reason}`);
      return;
    }
    void editCircuitAt(`接続: ${pending.port.endpoint} → ${port.endpoint}`, connectPortsMutator(pending.port, port));
    setConnectionSource(undefined);
    setHierarchyNotice(`接続完了: ${pending.port.endpoint} → ${port.endpoint}`);
  }, [editCircuitAt, interaction.tool, onPortClick]);

  // Port の hit-area を離れている間も、接続ドラッグの仮配線を Canvas 全体へ
  // 追従させる。Canvas の外へ出た/空白で離した場合は未確定の接続を破棄する。
  useEffect(() => {
    if (interaction.tool !== 'connect') return;
    const modelPoint = (event: PointerEvent): Point | undefined => {
      const svg = document.querySelector('.canvas svg') as SVGSVGElement | null;
      const ctm = svg?.getScreenCTM();
      if (!svg || !ctm) return undefined;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const model = point.matrixTransform(ctm.inverse());
      return { x: model.x, y: model.y };
    };
    const onMove = (event: PointerEvent) => {
      const pending = pendingConnectionRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      const point = modelPoint(event);
      if (!point || !pending.sourcePoint) return;
      pending.dragging = true;
      setConnectionPreview({ source: pending.sourcePoint, target: point });
      if (!(event.target instanceof Element && event.target.closest('.port__hit-area'))) {
        setHierarchyNotice(`接続中: ${pending.port.endpoint}`);
      }
    };
    const cancel = (event: PointerEvent) => {
      const pending = pendingConnectionRef.current;
      if (!pending || pending.pointerId !== event.pointerId) return;
      if (event.type === 'pointerup' && event.target instanceof Element && event.target.closest('.port__hit-area')) return;
      pendingConnectionRef.current = undefined;
      setConnectionPreview(undefined);
      setConnectionSource(undefined);
      setHierarchyNotice('接続をキャンセルしました');
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cancel);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', () => {
      if (pendingConnectionRef.current) {
        pendingConnectionRef.current = undefined;
        setConnectionPreview(undefined);
        setConnectionSource(undefined);
      }
    });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cancel);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [interaction.tool]);

  const onModulePortPointerDown = useCallback((port: ConnectionPort, pointerId: number, point?: Point) => {
    if (interaction.tool !== 'select' || !point || !port.endpoint.startsWith('$self.')) return;
    pendingModulePortRef.current = { endpoint: port.endpoint, moduleName: port.moduleName, pointerId, start: point, current: point };
    setModulePortPreview(point);
  }, [interaction.tool]);

  const onModulePortPointerMove = useCallback((pointerId: number, point?: Point) => {
    const pending = pendingModulePortRef.current;
    if (!pending || pending.pointerId !== pointerId || !point) return;
    pending.current = point;
    setModulePortPreview(point);
    setHierarchyNotice(`Port移動中: ${pending.endpoint}`);
  }, []);

  const onModulePortPointerUp = useCallback((port: ConnectionPort, pointerId: number, point?: Point) => {
    const pending = pendingModulePortRef.current;
    if (!pending || pending.pointerId !== pointerId) return;
    pendingModulePortRef.current = undefined;
    setModulePortPreview(undefined);
    const rawAnchor = point ?? pending.current;
    const owner = diagram?.layout?.flat.find((node) => node.kind === 'module-expanded' && (node.moduleName ?? node.instanceName) === pending.moduleName);
    const portName = pending.endpoint.slice('$self.'.length);
    const placement = owner?.ports.get(portName);
    const anchor = owner && placement
      ? (() => {
          const side = placement.side;
          const grid = Math.max(0.0001, diagram?.settings.routingGrid ?? 5);
          const snap = viewPrefs.snapToGrid;
          const along = side === 'left' || side === 'right' ? Math.min(owner.rect.y + owner.rect.h, Math.max(owner.rect.y + owner.headerHeight, rawAnchor.y)) : Math.min(owner.rect.x + owner.rect.w, Math.max(owner.rect.x, rawAnchor.x));
          const snapped = snap ? Math.round(along / grid) * grid : along;
          return side === 'left'
            ? { x: owner.rect.x, y: Math.min(owner.rect.y + owner.rect.h, Math.max(owner.rect.y + owner.headerHeight, snapped)) }
            : side === 'right'
              ? { x: owner.rect.x + owner.rect.w, y: Math.min(owner.rect.y + owner.rect.h, Math.max(owner.rect.y + owner.headerHeight, snapped)) }
              : side === 'top'
                ? { x: Math.min(owner.rect.x + owner.rect.w, Math.max(owner.rect.x, snapped)), y: owner.rect.y }
                : { x: Math.min(owner.rect.x + owner.rect.w, Math.max(owner.rect.x, snapped)), y: owner.rect.y + owner.rect.h };
        })()
      : rawAnchor;
    if (Math.hypot(anchor.x - pending.start.x, anchor.y - pending.start.y) < 1) return;
    const portRef = `${pending.moduleName}.${pending.endpoint.slice('$self.'.length)}`;
    if (isV2) {
      void updateLayoutAt(`Module Port移動: ${pending.endpoint}`, [{ op: 'set-port-placement', portRef, x: anchor.x, y: anchor.y }]);
    } else editDrawing(`Module Port移動: ${pending.endpoint}`, (drawing) => {
      const placements = [...(drawing.portPlacements ?? [])];
      const index = placements.findIndex((placement) => placement.portRef === portRef);
      const placement = { id: `port-placement-${pending.moduleName}-${pending.endpoint.slice('$self.'.length)}`, portRef, anchor };
      if (index >= 0) placements[index] = { ...placements[index]!, anchor };
      else placements.push(placement);
      return { ...drawing, portPlacements: placements };
    });
    setHierarchyNotice(`Port移動完了: ${port.endpoint}`);
  }, [diagram?.layout, diagram?.settings.routingGrid, editDrawing, isV2, updateLayoutAt, viewPrefs.snapToGrid]);

  const onRotateSymbol = useCallback((id: string, delta: 90 | -90) => {
    editDrawing('シンボル回転', (drawing) => {
      const placements = [...(drawing.symbolPlacements ?? [])];
      const index = placements.findIndex((placement) => placement.instanceId === id || placement.id === id);
      const current = index >= 0 ? placements[index]!.geometry.rotation ?? 0 : 0;
      const rotation = ((current + delta) % 360 + 360) % 360;
      if (index >= 0) placements[index] = { ...placements[index]!, geometry: { ...placements[index]!.geometry, rotation } };
      else {
        const node = diagram?.layout?.flat.find((candidate) => candidate.id === id);
        placements.push({ id: `symbol-placement-${id}`, instanceId: id, geometry: { x: node?.rect.x ?? 0, y: node?.rect.y ?? 0, width: node?.rect.w ?? 1, height: node?.rect.h ?? 1, rotation } });
      }
      return { ...drawing, symbolPlacements: placements };
    });
  }, [diagram?.layout, editDrawing]);

  const onNetLabelPointerDown = useCallback((netId: string, labelId: string, pointerId: number) => {
    pendingNetLabelRef.current = { netId, labelId, pointerId };
  }, []);
  const onNetLabelPointerMove = useCallback((pointerId: number, point: Point) => {
    const pending = pendingNetLabelRef.current;
    if (pending?.pointerId === pointerId) pending.point = point;
  }, []);
  const onNetLabelPointerUp = useCallback((pointerId: number, point: Point) => {
    const pending = pendingNetLabelRef.current;
    pendingNetLabelRef.current = undefined;
    if (!pending || pending.pointerId !== pointerId) return;
    const grid = diagram?.settings.routingGrid ?? 5;
    const snap = viewPrefs.snapToGrid;
    const anchor = snap ? { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid } : point;
    if (isV2) {
      void updateLayoutAt(`Netラベル移動: ${pending.netId}`, [{ op: 'set-net-label-anchor', netId: pending.netId, labelId: pending.labelId, x: anchor.x, y: anchor.y }]);
    } else editDrawing(`Netラベル移動: ${pending.netId}`, (drawing) => {
      const labels = [...(drawing.netLabels ?? [])];
      const index = labels.findIndex((label) => label.id === pending.labelId && label.netId === pending.netId);
      if (index >= 0) labels[index] = { ...labels[index]!, anchor };
      else labels.push({ id: pending.labelId, netId: pending.netId, anchor });
      return { ...drawing, netLabels: labels };
    });
  }, [diagram?.settings.routingGrid, editDrawing, isV2, updateLayoutAt, viewPrefs.snapToGrid]);

  const onAnnotationPointerDown = useCallback((annotationId: string, pointerId: number, point: Point) => {
    pendingAnnotationRef.current = { annotationId, pointerId, start: point, current: point };
  }, []);
  const onAnnotationPointerMove = useCallback((pointerId: number, point: Point) => {
    const pending = pendingAnnotationRef.current;
    if (pending?.pointerId === pointerId) pending.current = point;
  }, []);
  const onAnnotationPointerUp = useCallback((pointerId: number, point: Point) => {
    const pending = pendingAnnotationRef.current;
    pendingAnnotationRef.current = undefined;
    if (!pending || pending.pointerId !== pointerId) return;
    const dx = point.x - pending.start.x;
    const dy = point.y - pending.start.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const grid = diagram?.settings.grid ?? 5;
    const snap = viewPrefs.snapToGrid;
    editDrawing(`自由テキスト移動: ${pending.annotationId}`, (drawing) => ({
      ...drawing,
      labels: (drawing.labels ?? []).map((annotation) => {
        if (annotation.id !== pending.annotationId) return annotation;
        const x = annotation.geometry.x + dx;
        const y = annotation.geometry.y + dy;
        return { ...annotation, geometry: { ...annotation.geometry, x: snap ? Math.round(x / grid) * grid : x, y: snap ? Math.round(y / grid) * grid : y } };
      }),
    }));
  }, [diagram?.settings.grid, editDrawing, viewPrefs.snapToGrid]);

  const onShapePointerDown = useCallback((shapeId: string, pointerId: number, point: Point) => {
    const shape = (layers.drawingDefaults as DrawingJson | undefined)?.shapes?.find((item) => item.id === shapeId);
    if (!shape) return;
    pendingShapeRef.current = { shapeId, pointerId, start: point };
    setSelection(new Set([shapeId]));
    setShapeDragPreview({ id: shapeId, dx: 0, dy: 0 });
  }, [layers.drawingDefaults]);
  const onShapePointerMove = useCallback((pointerId: number, point: Point) => {
    const pending = pendingShapeRef.current;
    if (!pending || pending.pointerId !== pointerId) return;
    setShapeDragPreview({ id: pending.shapeId, dx: point.x - pending.start.x, dy: point.y - pending.start.y });
  }, []);
  const onShapePointerUp = useCallback((pointerId: number, point: Point) => {
    const pending = pendingShapeRef.current;
    pendingShapeRef.current = undefined;
    setShapeDragPreview(undefined);
    if (!pending || pending.pointerId !== pointerId) return;
    const dx = point.x - pending.start.x;
    const dy = point.y - pending.start.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const grid = diagram?.settings.grid ?? 5;
    const snap = viewPrefs.snapToGrid;
    editDrawing(`Shape移動: ${pending.shapeId}`, (drawing) => ({
      ...drawing,
      shapes: (drawing.shapes ?? []).map((shape) => {
        if (shape.id !== pending.shapeId) return shape;
        const x = shape.geometry.x + dx;
        const y = shape.geometry.y + dy;
        return { ...shape, geometry: { ...shape.geometry, x: snap ? Math.round(x / grid) * grid : x, y: snap ? Math.round(y / grid) * grid : y } };
      }),
    }));
  }, [diagram?.settings.grid, editDrawing, viewPrefs.snapToGrid]);

  const onShapeDoubleClick = useCallback((shapeId: string) => {
    const shape = (layers.drawingDefaults as DrawingJson | undefined)?.shapes?.find((item) => item.id === shapeId);
    if (!shape) return;
    const width = Number(window.prompt('Shape Width', String(shape.geometry.width)));
    const height = Number(window.prompt('Shape Height', String(shape.geometry.height)));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 8 || height < 8) return;
    editDrawing(`Shapeリサイズ: ${shapeId}`, (drawing) => ({
      ...drawing,
      shapes: (drawing.shapes ?? []).map((item) => item.id === shapeId ? { ...item, geometry: { ...item.geometry, width, height } } : item),
    }));
  }, [editDrawing, layers.drawingDefaults]);

  const onAssetPointerDown = useCallback((assetId: string, pointerId: number, point: Point) => {
    if (!(layers.drawingDefaults as DrawingJson | undefined)?.assets?.some((asset) => asset.id === assetId)) return;
    pendingAssetRef.current = { assetId, pointerId, start: point };
    setSelection(new Set([assetId]));
    setAssetDragPreview({ id: assetId, dx: 0, dy: 0 });
  }, [layers.drawingDefaults]);
  const onAssetPointerMove = useCallback((pointerId: number, point: Point) => {
    const pending = pendingAssetRef.current;
    if (pending?.pointerId === pointerId) setAssetDragPreview({ id: pending.assetId, dx: point.x - pending.start.x, dy: point.y - pending.start.y });
  }, []);
  const onAssetPointerUp = useCallback((pointerId: number, point: Point) => {
    const pending = pendingAssetRef.current;
    pendingAssetRef.current = undefined;
    setAssetDragPreview(undefined);
    if (!pending || pending.pointerId !== pointerId) return;
    const dx = point.x - pending.start.x; const dy = point.y - pending.start.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const grid = diagram?.settings.grid ?? 5;
    const snap = viewPrefs.snapToGrid;
    editDrawing(`Asset移動: ${pending.assetId}`, (drawing) => ({
      ...drawing,
      assets: (drawing.assets ?? []).map((asset) => {
        if (asset.id !== pending.assetId) return asset;
        const x = asset.geometry.x + dx; const y = asset.geometry.y + dy;
        return { ...asset, geometry: { ...asset.geometry, x: snap ? Math.round(x / grid) * grid : x, y: snap ? Math.round(y / grid) * grid : y } };
      }),
    }));
  }, [diagram?.settings.grid, editDrawing, viewPrefs.snapToGrid]);

  const onAssetDoubleClick = useCallback((assetId: string) => {
    const asset = (layers.drawingDefaults as DrawingJson | undefined)?.assets?.find((item) => item.id === assetId);
    if (!asset) return;
    const width = Number(window.prompt('Asset Width', String(asset.geometry.width)));
    const height = Number(window.prompt('Asset Height', String(asset.geometry.height)));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 8 || height < 8) return;
    editDrawing(`Assetリサイズ: ${assetId}`, (drawing) => ({
      ...drawing,
      assets: (drawing.assets ?? []).map((item) => item.id === assetId ? { ...item, geometry: { ...item.geometry, width, height } } : item),
    }));
  }, [editDrawing, layers.drawingDefaults]);

  useEffect(() => {
    if (interaction.tool !== 'connect') setConnectionSource(undefined);
  }, [interaction.tool]);

  useEffect(() => {
    const cancelModulePortDrag = () => { pendingModulePortRef.current = undefined; setModulePortPreview(undefined); };
    window.addEventListener('pointercancel', cancelModulePortDrag);
    return () => window.removeEventListener('pointercancel', cancelModulePortDrag);
  }, []);

  useEffect(() => {
    if (interaction.tool !== 'select') { pendingModulePortRef.current = undefined; setModulePortPreview(undefined); }
  }, [interaction.tool]);

  useEffect(() => {
    const cancelConnectionDrag = () => {
      if (pendingConnectionRef.current?.dragging) setHierarchyNotice('接続をキャンセルしました');
      pendingConnectionRef.current = undefined;
      setConnectionPreview(undefined);
    };
    window.addEventListener('pointerup', cancelConnectionDrag);
    window.addEventListener('pointercancel', cancelConnectionDrag);
    return () => {
      window.removeEventListener('pointerup', cancelConnectionDrag);
      window.removeEventListener('pointercancel', cancelConnectionDrag);
    };
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(currentRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  /**
   * Tab で両パネルを一時的に隠し、Canvas を最大化する (Checklist 要望)。
   * テキスト入力中はブラウザ標準のフォーカス移動を優先し、奪わない
   * (§11 の「Text 入力中に単キー Shortcut を奪わない」と同じ方針)。
   */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return;
      if (isTextEntryTarget(e.target)) return;
      e.preventDefault();
      setPanelsHiddenByTab((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClipboardShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextEntryTarget(event.target)) return;
      if (event.key.toLowerCase() === 'c') { event.preventDefault(); onCopy(); }
      else if (event.key.toLowerCase() === 'x') { event.preventDefault(); onCut(); }
      else if (event.key.toLowerCase() === 'v') { event.preventDefault(); onPaste(); }
    };
    window.addEventListener('keydown', onClipboardShortcut);
    return () => window.removeEventListener('keydown', onClipboardShortcut);
  }, [onCopy, onCut, onPaste]);

  useEffect(() => {
    setPortProvider(createPortProvider(resolveSymbolStyle(undefined)));
    // PRJ-001 (CHATGPT_CONVERSATION_PRODUCT_SPEC.md §6.1 / GAP_CLOSURE_IMPLEMENTATION_SPEC.md
    // §11.1): 起動時に debug 用 Sample を自動選択しない。代わりに Welcome 画面
    // (下の `!loaded && !loading` 分岐) から明示操作で開く。Sample data 自体は
    // 削除しない (PRJ-005) — 開発用として `openSample()` から変わらず開ける。
  }, [setPortProvider]);

  const openSample = useCallback((projectPath: string) => {
    void open(projectPath, sampleReader);
  }, [open]);

  /** R7: Alt+G で dev-only debug overlay (keepout/port normal可視化) を切替。 */
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'g' && e.key !== 'G') return;
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (isTextEntryTarget(e.target)) return;
      e.preventDefault();
      setShowDebugOverlay((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /**
   * R7: `__CAD_DEBUG__` と DebugOverlay (SVG可視化) が同一の RenderScene を
   * 共有する。どちらも独自計算はせず、この1箇所の派生値を読むだけ
   * (ARCHITECTURE_GATE.md §7 の原則を可視化レイヤーにも適用)。
   */
  const renderScene = useMemo(
    () => (diagram?.layout ? buildRenderScene(diagram.layout) : null),
    [diagram?.layout],
  );

  /**
   * `window.__CAD_DEBUG__` (dev-only)。
   *
   * ARCHITECTURE_GATE.md §7 / R2_VERTICAL_SLICE_DESIGN.md §8 の設計通り:
   *   - getLayout() は diagram.layout をそのまま返す (GeometryEngineを通さない)
   *   - getScene()/getSymbolGeometry()/getPortGeometry() は
   *     buildRenderScene(diagram.layout) の結果を読むだけ (独自計算禁止)
   * 依存配列を付けず毎レンダーで再代入することで、closure が古い state を
   * 掴んだままにならないようにする (dev-onlyなのでコストは無視できる)。
   */
  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const scene = renderScene;

    window.__CAD_DEBUG__ = {
      getLayout: () =>
        diagram?.layout ? { flat: [...diagram.layout.flat], size: diagram.layout.size } : null,
      getScene: () => scene,
      getSymbolGeometry: (id) => scene?.symbols.find((s) => s.id === id) ?? null,
      getPortGeometry: (symbolId, portName) => {
        const sym = scene?.symbols.find((s) => s.id === symbolId);
        return sym?.ports.find((p) => p.name === portName) ?? null;
      },
      getSelection: () => [...selection],
      getViewport: () => interaction.viewport,
      getDragPreview: () => {
        if (!interaction.dragPreview) return null;
        const offsets: Record<string, { dx: number; dy: number }> = {};
        for (const [id, delta] of interaction.dragPreview.offsets) offsets[id] = delta;
        return { offsets };
      },
      getRoutingCoverage,
      getRoutingApplicationRate,
      getOverrides: () => layers.overrides ?? null,
    };
  });

  /** Open Project Folder (Phase 11 §11.B)。選択/解決/エラー分類は `useProjectWorkspace` に集約している。 */
  const onOpenProjectFolder = useCallback(() => {
    void projectWorkspace.openFolder(() => {
      setSelection(new Set());
      setRootModule(undefined);
    });
  }, [projectWorkspace]);

  const onSaveProjectFolder = useCallback(() => {
    void projectWorkspace.save();
  }, [projectWorkspace]);

  const onCreateProject = useCallback(
    (projectName: string, topModuleName: string) => {
      setIsCreatingProject(true);
      void projectWorkspace.createProject(projectName, topModuleName, () => {
        setShowCreateProjectDialog(false);
        setSelection(new Set());
        setRootModule(undefined);
        setIsCreatingProject(false);
      });
    },
    [projectWorkspace],
  );

  // Autosave (仕様書 §12)。レイヤが変わるたびに書き込みを予約する。
  // 保存に失敗してもアプリは止めない
  const autosaver = useRef<ReturnType<typeof createAutosaver> | undefined>(undefined);
  useEffect(() => {
    autosaver.current ??= createAutosaver(createStore());
    return () => {
      void autosaver.current?.flush();
      autosaver.current?.dispose();
      autosaver.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (!layers.circuit) return;
    autosaver.current?.schedule({
      key: AUTOSAVE_KEY,
      ...(layers.project ? { project: layers.project } : {}),
      ...(layers.circuit ? { circuit: layers.circuit } : {}),
      ...(layers.drawingDefaults ? { drawingDefaults: layers.drawingDefaults } : {}),
      overrides: layers.overrides,
    });
  }, [layers]);

  /** JSON エディタに出す文字列。レイヤの内容をそのまま整形する。 */
  const jsonDocuments = useMemo(
    () => {
      const docs: Array<{
        kind: SchemaName | 'diagram-css';
        label: string;
        text: string;
        readOnly?: boolean;
        language?: string;
      }> = [
        { kind: 'circuit' as SchemaName, label: 'circuit.json', text: stringify(layers.circuit) },
        { kind: 'drawing' as SchemaName, label: 'drawing.json', text: stringify(layers.drawingDefaults) },
        { kind: 'user-overrides' as SchemaName, label: 'overrides.json', text: stringify(layers.overrides) },
      ];

      // CSS ドキュメントを追加
      if (isV2 && styleFilePath && cssText !== undefined) {
        docs.push({
          kind: 'diagram-css',
          label: 'diagram.css',
          text: cssText,
          language: 'css',
          readOnly: false,
        });
      }

      return docs;
    },
    [layers, isV2, styleFilePath, cssText],
  );

  // CSS エディタを開いたときにファイル内容を読み込む
  useEffect(() => {
    if (editorMode !== 'css') return;
    if (!isV2 || !styleFilePath) return;

    const load = async () => {
      const state = useDocumentStore.getState();
      const overlayText = state.fileOverlay[styleFilePath];
      if (overlayText !== undefined) {
        setCssText(overlayText);
        return;
      }
      if (!state.baseRead) {
        setCssText('');
        return;
      }
      try {
        const text = await state.baseRead(styleFilePath);
        setCssText(text);
      } catch {
        setCssText('');
      }
    };
    void load();
  }, [editorMode, isV2, styleFilePath]);

  // CSS エディタのコミット値をファイルオーバーレイから同期する (JsonEditor と同じパターン)
  // Undo/Redo 時にエディタを最新状態に保つ
  useEffect(() => {
    if (!isV2 || !styleFilePath) return;

    if (localCssRef.current) {
      localCssRef.current = false;
      return;
    }

    const committedCss = fileOverlay[styleFilePath];
    if (committedCss !== undefined && committedCss !== cssText) {
      setCssText(committedCss);
    }
  }, [fileOverlay, styleFilePath, isV2, cssText]);

  /**
   * JSON/CSS エディタの編集をレイヤへ流す。
   * 解析できない途中状態では何もしない——打鍵ごとに図が消えるのを防ぐ。
   */
  const applyJson = useCallback(
    (kind: SchemaName | 'diagram-css', text: string) => {
      if (kind === 'diagram-css') {
        // CSS エディタの場合は parse errors を表示するだけで、自動適用はしない
        const sheet = parseStylesheet(text);
        setCssParseErrors(sheet.errors);
        localCssRef.current = true;
        setCssText(text);
        return;
      }

      const parsed = parseTolerant<Record<string, unknown>>(text);
      if (!parsed.ok) return;

      if (kind === 'circuit') void editCircuitAt('JSON 編集 (circuit)', () => parsed.value as CircuitJson);
      else if (kind === 'drawing') editDrawing('JSON 編集 (drawing)', () => parsed.value as DrawingJson);
    },
    [editCircuitAt, editDrawing],
  );

  const exportDiagram = useCallback(async () => {
    if (!diagram?.layout) return;
    await saveFile({
      suggestedName: `${effectiveRoot || 'diagram'}.svg`,
      contents: exportSvg(diagram.layout, diagram.settings, { title: effectiveRoot }),
      mimeType: 'image/svg+xml',
      extension: '.svg',
      description: 'SVG 図面',
    });
  }, [diagram, effectiveRoot]);

  const saveCircuit = useCallback(async () => {
    await saveFile({
      suggestedName: 'circuit.json',
      contents: stringify(layers.circuit),
      mimeType: 'application/json',
      extension: '.json',
      description: '回路 JSON',
    });
  }, [layers.circuit]);

  // ---------------------------------------------------------------- 図形 ⇄ JSON

  const jsonPanelRef = useRef<JsonEditorPanelHandle>(null);

  /** 図形→JSONで複数箇所が見つかったときの候補一覧 (指示Aフェーズ5)。 */
  const [navCandidates, setNavCandidates] = useState<SourceRange[]>([]);
  const [navIndex, setNavIndex] = useState(0);

  const revealNavCandidate = useCallback((range: SourceRange) => {
    const tryReveal = (attemptsLeft: number) => {
      if (jsonPanelRef.current) {
        jsonPanelRef.current.revealInTab('circuit', range);
      } else if (attemptsLeft > 0) {
        // requestAnimationFrame はタブが非アクティブだと止まるため setTimeout でリトライする
        setTimeout(() => tryReveal(attemptsLeft - 1), 30);
      }
    };
    tryReveal(60);
  }, []);

  /**
   * 図形 → JSON。通常クリックは図形選択専用のままにし、Alt+クリックのときだけ
   * JSON 側へジャンプする (「通常のマウス操作を最優先」というユーザー方針どおり)。
   * id → instanceName → moduleName の順に検索し、最初にヒットしたキーの
   * 全候補 (複数箇所) を候補一覧にする。1件だけならそのまま跳び、2件以上なら
   * ナビゲーションバーで前へ/次へ辿れるようにする。
   */
  const jumpToJson = useCallback(
    (node: LayoutNode) => {
      const text = stringify(layers.circuit);
      const candidates: { key: 'id' | 'instanceName' | 'moduleName'; value: string }[] = [
        { key: 'id', value: node.symbol.id },
        { key: 'instanceName', value: node.instanceName },
        ...(node.moduleName ? [{ key: 'moduleName' as const, value: node.moduleName }] : []),
      ];

      for (const c of candidates) {
        const ranges = locateAllInSource(text, c);
        if (ranges.length > 0) {
          useUiPrefs.getState().setEditorMode('json');
          setNavNotice(undefined);
          setNavCandidates(ranges);
          setNavIndex(0);
          revealNavCandidate(ranges[0]!);
          return;
        }
      }

      // 仕様書 §8 と同じ方針: 見つからなくても操作は止めない。通知だけ出す
      setNavCandidates([]);
      setNavNotice(`"${node.instanceName}" の直接の JSON 定義が見つからない (自動生成物の可能性がある)`);
    },
    [layers.circuit, revealNavCandidate],
  );

  const navGo = useCallback(
    (delta: number) => {
      if (navCandidates.length < 2) return;
      setNavIndex((i) => {
        const next = (i + delta + navCandidates.length) % navCandidates.length;
        revealNavCandidate(navCandidates[next]!);
        return next;
      });
    },
    [navCandidates, revealNavCandidate],
  );

  // F4 / Shift+F4 で図形→JSON の複数候補間を移動する。テキスト入力中は奪わない
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'F4' || navCandidates.length < 2) return;
      if (isTextEntryTarget(e.target)) return;
      e.preventDefault();
      navGo(e.shiftKey ? -1 : 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navCandidates, navGo]);

  /** JSON → 図形。カーソル位置の id/instanceName に一致する図形を選択して寄せる。 */
  const jumpFromJson = useCallback(
    (entity: { key: EntityKey; value: string } | undefined) => {
      if (!sourceNavEnabled || !entity || !diagram?.layout) return;
      const node = diagram.layout.flat.find(
        (n) => n.symbol.id === entity.value || n.instanceName === entity.value,
      );
      if (!node) return;
      setSelection(new Set([node.id]));
      interaction.revealRect(node.rect);
    },
    [sourceNavEnabled, diagram?.layout, interaction],
  );

  const select = useCallback(
    (id: string, additive: boolean, alt = false) => {
      if (alt && sourceNavEnabled) {
        const node = diagram?.layout?.flat.find((n) => n.id === id);
        setSelection(new Set([id]));
        if (node) jumpToJson(node);
        return;
      }
      setSelection((prev) => {
        if (!additive) return new Set([id]);
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [sourceNavEnabled, diagram?.layout, jumpToJson],
  );

  /**
   * Problems から該当エンティティへ跳ぶ (仕様書 §8)。
   * 図に出ていない要素 (Module 名だけの Issue など) は選択だけして寄せない。
   */
  const selectAndReveal = useCallback(
    (entityId: string) => {
      setSelection(new Set([entityId]));
      const node = diagram?.layout?.flat.find((n) => n.id === entityId);
      if (node) interaction.revealRect(node.rect);
    },
    [diagram?.layout, interaction],
  );

  return (
    <div className="app">
      <header className="app__header">
        <span className="app__title">Semiconductor Diagram Editor</span>
        <nav className="app__nav">
          <a href="#/" className={route === 'document' ? 'is-active' : ''}>
            回路図
          </a>
          <a href="#/catalog" className={route === 'catalog' ? 'is-active' : ''}>
            シンボル一覧
          </a>
          <a href="#/symbol-editor" className={route === 'symbol-editor' ? 'is-active' : ''}>
            シンボルエディタ
          </a>
        </nav>
        <span className="app__milestone">M10: Concept 図</span>
      </header>

      {route === 'catalog' && (
        <main className="app__body">
          <CatalogPage />
        </main>
      )}

      {route === 'symbol-editor' && <><SymbolFileLoader /><SymbolEditorPage /></>}

      {route === 'document' && (
        <>
          <Ribbon
            tool={interaction.tool}
            setTool={interaction.setTool}
            zoomIn={interaction.zoomIn}
            zoomOut={interaction.zoomOut}
            fitAll={interaction.fitAll}
            undo={undoWithLayoutPreservation}
            redo={redo}
            history={history}
            profile={loaded?.resolved.drawing.inputProfile}
            editorMode={editorMode}
            toggleEditorMode={openEditorMode}
            canShowCss={isV2 && styleFilePath !== undefined}
            showSidePanel={showSidePanel}
            toggleSidePanel={toggleShowSidePanel}
            sourceNavEnabled={sourceNavEnabled}
            toggleSourceNav={() => setSourceNavEnabled((v) => !v)}
            onExportSvg={exportDiagram}
            onSaveCircuit={saveCircuit}
            viewPrefs={viewPrefs}
            onToggleView={updateViewPref}
            guides={guides}
            onAddHorizontalGuide={addHorizontalGuide}
            onAddVerticalGuide={addVerticalGuide}
            onDeleteGuide={deleteGuide}
            onDeleteAllGuides={deleteAllGuides}
            onCopy={onCopy}
            onCut={onCut}
            onPaste={onPaste}
            zoomPercent={interaction.zoomPercent}
            onOpenProjectFolder={onOpenProjectFolder}
            onSaveProjectFolder={onSaveProjectFolder}
            isFolderBacked={projectWorkspace.isFolderBacked}
            workspaceName={projectWorkspace.workspaceName}
            hasPendingFolderChanges={Object.keys(fileOverlay).length > 0}
            selection={selection}
            flat={flat}
            edit={edit}
            updateLayoutAt={updateLayoutAt}
            isV2={isV2}
            onAutoLayout={diagram?.runAutoLayout}
            onReroute={diagram?.runReroute}
            onInsertSymbol={onInsertSymbol}
            onInsertAnnotation={onInsertAnnotation}
            onInsertAsset={onInsertAsset}
            onInsertSharedBus={onInsertSharedBus}
            onInsertStageSpan={onInsertStageSpan}
            onInsertShape={onInsertShape}
            onInsertStack={onInsertStack}
            onInsertStructuredBlock={onInsertStructuredBlock}
            onGroup={onGroup}
            onUngroup={onUngroup}
            onRepeatArray={onRepeatArray}
            onCreatePortArray={onCreatePortArray}
            onApplyStyle={(property, value) => {
              const selectedShape = (loaded?.resolved.drawing.shapes ?? []).find((shape) => selection.has(shape.id));
              if (selectedShape) {
                editDrawing(`Shape ${property} 変更`, (drawing) => ({
                  ...drawing,
                  shapes: (drawing.shapes ?? []).map((shape) => shape.id !== selectedShape.id ? shape : {
                    ...shape,
                    fill: property === 'fill' ? value : shape.fill,
                    stroke: property === 'stroke' ? value : shape.stroke,
                    strokeWidth: property === 'stroke-width' ? Number(value) : shape.strokeWidth,
                    dash: property === 'stroke-dasharray' ? (value === 'none' ? undefined : value) : shape.dash,
                    textColor: property === 'color' ? value : shape.textColor,
                    fontSize: property === 'font-size' ? Number(value) : shape.fontSize,
                    fontWeight: property === 'font-weight' ? value : shape.fontWeight,
                  }),
                }));
                return;
              }
              const selectedNode = flat.find((node) => selection.has(node.id));
              if (!selectedNode) return;
              if (isV2 && styleFilePath) {
                void updateStyleAt(`Ribbon ${property} 変更`, [
                  { selector: `#${selectedNode.id}`, declarations: { [property]: value } },
                ]);
                return;
              }
              // Legacy projects have no stylesheet overlay. Persist the same
              // instance-scoped appearance through drawing.symbolOverrides so
              // the enabled format controls never become a silent no-op.
              editDrawing(`Ribbon ${property} 変更`, (drawing) => {
                const symbolOverrides = { ...(drawing.symbolOverrides ?? {}) };
                const current = { ...(symbolOverrides[selectedNode.id] ?? {}) };
                if (property === 'fill') current.fill = value;
                else if (property === 'stroke') current.stroke = value;
                else if (property === 'stroke-width') current.strokeWidth = Number(value);
                else if (property === 'font-family') current.fontFamily = value;
                else if (property === 'font-size') current.fontSize = Number(value);
                else if (property === 'font-weight') current.fontWeight = value;
                else if (property === 'font-style') current.fontStyle = value;
                else if (property === 'color') current.color = value;
                else return drawing;
                symbolOverrides[selectedNode.id] = current;
                return { ...drawing, symbolOverrides };
              });
            }}
            selectedStyle={selectedStyle}
          />
          {projectWorkspace.notice && (
            <p
              className={`folder-notice folder-notice--${projectWorkspace.notice.kind}`}
              onClick={projectWorkspace.dismissNotice}
              title="クリックで閉じる"
            >
              {projectWorkspace.notice.message}
            </p>
          )}

          <div
            className={[
              'workspace',
              editorMode !== 'none' && !panelsHiddenByTab ? 'workspace--with-editor' : '',
              showSidePanel && !panelsHiddenByTab ? 'workspace--with-side' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ gridTemplateColumns: workspaceColumns }}
          >
            <div className="workspace__canvas">
              {loading && <p className="app__note">読み込み中…</p>}
              {!loading && !loaded && (
                <div className="app__welcome">
                  <h2>プロジェクトを開く</h2>
                  <p className="app__note">起動時に Sample を自動で開くのをやめました。下から選んでください。</p>
                  <div className="app__welcome-actions">
                    <button type="button" onClick={onOpenProjectFolder}>
                      📁 プロジェクトフォルダを開く
                    </button>
                    {projectWorkspace.supportsFileSystemAccess && (
                      <button type="button" onClick={() => setShowCreateProjectDialog(true)}>
                        ✨ 新規プロジェクトを作成
                      </button>
                    )}
                  </div>
                  <SampleGallery samples={SAMPLES} onOpen={openSample} disabled={loading} />
                </div>
              )}
              {showCreateProjectDialog && (
                <CreateProjectDialog
                  onConfirm={onCreateProject}
                  onCancel={() => setShowCreateProjectDialog(false)}
                  isLoading={isCreatingProject}
                />
              )}
              {!loading && loaded && !diagram?.layout && (
                <p className="app__note">図を描画できるドキュメントが無い。</p>
              )}
              {diagram?.layout && canvasSettings && (
                  <Canvas
                  layout={diagram.layout}
                  settings={canvasSettings}
                  interaction={interaction}
                  selection={selection}
                    onSelect={select}
                    onPortClick={onPortClick}
                    onPortPointerDown={onPortPointerDown}
                    onPortPointerMove={onPortPointerMove}
                    onPortPointerUp={onPortPointerUp}
                    onModulePortPointerDown={onModulePortPointerDown}
                    onModulePortPointerMove={onModulePortPointerMove}
                    onModulePortPointerUp={onModulePortPointerUp}
                    modulePortPreview={modulePortPreview}
                    onEdgeContextMenu={onEdgeContextMenu}
                    onEdgeDoubleClick={onEdgeDoubleClick}
                    onNetLabelPointerDown={onNetLabelPointerDown}
                    onNetLabelPointerMove={onNetLabelPointerMove}
                    onNetLabelPointerUp={onNetLabelPointerUp}
                    onAnnotationDoubleClick={onAnnotationDoubleClick}
                    onAnnotationPointerDown={onAnnotationPointerDown}
                    onAnnotationPointerMove={onAnnotationPointerMove}
                    onAnnotationPointerUp={onAnnotationPointerUp}
                    onShapePointerDown={onShapePointerDown}
                    onShapePointerMove={onShapePointerMove}
                    onShapePointerUp={onShapePointerUp}
                    shapeDragPreview={shapeDragPreview}
                    onShapeDoubleClick={onShapeDoubleClick}
                    onAssetPointerDown={onAssetPointerDown}
                    onAssetPointerMove={onAssetPointerMove}
                    onAssetPointerUp={onAssetPointerUp}
                    assetDragPreview={assetDragPreview}
                    onAssetDoubleClick={onAssetDoubleClick}
                    connectionPreview={connectionPreview}
                >
                  {showDebugOverlay ? <DebugOverlay scene={renderScene} /> : undefined}
                </Canvas>
              )}
              {panelsHiddenByTab && (
                <p className="workspace__tab-hint">Tab でパネルを再表示</p>
              )}
              {navNotice && (
                <p className="workspace__nav-notice" onAnimationEnd={() => setNavNotice(undefined)}>
                  {navNotice}
                </p>
              )}
              {navCandidates.length > 1 && (
                <div className="workspace__nav-bar">
                  <span className="nav-bar__badge nav-bar__badge--circuit">circuit</span>
                  <span className="nav-bar__count">
                    {navIndex + 1}/{navCandidates.length}
                  </span>
                  <button type="button" onClick={() => navGo(-1)} title="前へ (Shift+F4)">
                    ◀ 前へ
                  </button>
                  <button type="button" onClick={() => navGo(1)} title="次へ (F4)">
                    次へ ▶
                  </button>
                </div>
              )}
            </div>

            {editorMode !== 'none' && !panelsHiddenByTab && (
              <Splitter
                orientation="vertical"
                aria-label="エディタパネルの幅"
                onDrag={(dx) => setJsonPanelWidth(jsonPanelWidth - dx)}
                onDoubleClick={resetJsonPanelWidth}
              />
            )}
            {editorMode !== 'none' && !panelsHiddenByTab && (
              <div className="workspace__editor">
                <Suspense fallback={<p className="app__note">エディタを読み込み中…</p>}>
                  <JsonEditorPanel
                    ref={jsonPanelRef}
                    documents={jsonDocuments}
                    activeKind={editorMode === 'css' ? 'diagram-css' : 'circuit'}
                    onChange={applyJson}
                    onCursorEntity={editorMode === 'json' ? jumpFromJson : undefined}
                    cssParseErrors={editorMode === 'css' ? cssParseErrors : undefined}
                    onApplyCss={
                      editorMode === 'css'
                        ? async (text) => {
                            if (!isV2 || !styleFilePath) return;
                            const sheet = parseStylesheet(text);
                            if (sheet.errors.length > 0) {
                              setCssParseErrors(sheet.errors);
                              return;
                            }
                            setCssParseErrors([]);
                            // 追加/更新だけでなく削除も含め、編集後の stylesheet を丸ごと安全に置換する
                            const ops: StyleUpdateOp[] = [{ op: 'replace-stylesheet', rules: sheet.rules, atConstraints: sheet.atConstraints }];
                            await updateStyleAt('CSS 編集', ops);
                          }
                        : undefined
                    }
                  />
                </Suspense>
              </div>
            )}

            {showSidePanel && !panelsHiddenByTab && (
              <Splitter
                orientation="vertical"
                aria-label="右パネルの幅"
                onDrag={(dx) => setSidePanelWidth(sidePanelWidth - dx)}
                onDoubleClick={resetSidePanelWidth}
              />
            )}
            {showSidePanel && !panelsHiddenByTab && (
            <SidePanelTabs
              loaded={loaded}
              rootModule={rootModule}
              drillPast={drillPast}
              drillFuture={drillFuture}
              navigateRoot={navigateRoot}
              goBack={goBack}
              goForward={goForward}
              goToParent={goToParent}
              focusRoot={focusRoot}
              setFocusRoot={setFocusRoot}
              presentationOverrides={presentationOverrides}
              setPresentationOverrides={setPresentationOverrides}
              selection={selection}
              select={select}
              flat={flat}
              edit={edit}
              jumpToJson={jumpToJson}
              isV2={isV2}
              onResizeSymbol={onResizeSymbol}
              diagram={diagram}
              selectAndReveal={selectAndReveal}
              hierarchyDrag={hierarchyDrag}
              onHierarchyDragStart={(ids) => {
                setHierarchyDrag({ ids: [...ids] });
                setHierarchyNotice(`Move ${ids.length} symbol${ids.length === 1 ? '' : 's'}: choose a Module Definition`);
              }}
              onHierarchyDragTarget={(ids, targetModuleName) => {
                updateHierarchyDragTarget(ids, targetModuleName);
              }}
              onHierarchyDrop={commitHierarchyMove}
              onHierarchyDragEnd={finishHierarchyDrag}
              drawing={layers.drawingDefaults}
              editDrawing={editDrawing}
              circuit={layers.circuit as CircuitJson | undefined}
              editCircuitAt={(label, mutate) => { void editCircuitAt(label, mutate); }}
              onRotateSymbol={onRotateSymbol}
            />
            )}
          </div>

          {loaded && diagram && (
            <StatusBar
              loaded={loaded}
              issues={diagram.issues}
              selection={selection}
              refined={diagram.refined}
              stale={diagram.stale}
              interactionNotice={hierarchyNotice}
            />
          )}
        </>
      )}
    </div>
  );
}

/** レイヤを人が読める JSON へ。エディタに出す形。 */
function stringify(value: unknown): string {
  if (value === undefined) return '{}';
  return JSON.stringify(value, null, 2);
}
