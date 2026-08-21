/**
 * Canvas の操作を入力プロファイルへ結び付ける (仕様書 §11)。
 *
 * 重要な制約が2つある:
 *   - Canvas にフォーカスがあるときだけ適用する
 *   - JSON エディタ / Inspector 入力中は単キーショートカットを奪わない
 *
 * どちらも `bindings.ts` の純関数側で判定し、ここは配線に徹する。
 *
 * ドラッグ終了の保証について: `setPointerCapture` は多くの場合
 * ブラウザがポインタイベントを捕捉元の要素へ retarget してくれるが、
 * それだけに頼ると「Canvas 外で mouseup された」「タブ切り替えで
 * pointercancel が飛んだ」ケースを取りこぼす。window レベルの
 * pointerup/pointercancel も必ず listen し、ドラッグ状態を確実に閉じる。
 *
 * 図形操作 (move/resize/marquee, Symbol Shape Fidelity修正指示・GUI整合性指示) は
 * `select` ツールの PointerDown/Move/Up だけで完結させ、Hand/Zoom Area とは
 * 状態を混同しない。ヒットテストは DOM ではなく `flat` (LayoutNode[]) の
 * rect を使う (既存の選択/ヒットテスト方針を踏襲)。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { GuideJson, InputProfileJson, Point, Rect } from '../core/model/types';
import { snapRectToGuides } from './guides';
import type { LayoutNode } from '../core/layout/types';
import { isResizableSymbolType } from '../core/symbols/capability';
import {
  buildProfile,
  resolveKeyCommand,
  resolveMouseCommand,
  type CommandName,
} from './bindings';
import {
  clientToModel,
  fitTo,
  panBy,
  pixelsToModel,
  unionRects,
  zoomBy,
  zoomIn,
  zoomOut,
  directionalZoom,
  type Viewport,
} from './viewport';

export type Tool = 'select' | 'hand' | 'range-select' | 'connect' | 'zoom-area';

export type HandleId = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** クリックとドラッグを区別する閾値 (画面 px)。 */
const DRAG_THRESHOLD_PX = 4;
/** Resize Handle の当たり判定サイズ (画面 px)。 */
const HANDLE_HIT_PX = 8;
/** Snap の吸着範囲 (画面 px)。 */
const SNAP_PX = 8;

/**
 * Resize可能かどうか。仕様: 標準回路Symbol (MUX/DFF/Synchronizer/ICG/
 * Combinational Logic/Comparator/Gate/FIFO/SRAM/ROM/Gray/Edge detector等)
 * は固定サイズでResize禁止。Moduleのみresize可能。
 *
 * 判定そのものは `isResizableSymbolType` (Inspector/Ribbon/MCP resize_entity と共有)
 * に委ねる。Canvas 側は node.kind が module-collapsed/module-expanded のときだけ
 * resize handle を要求する形のままだが、内部の type/variant 判定を1箇所へ集約した
 * (Codexレビュー P0-4: 「同じ制約をCanvasだけに実装し、他経路へ伝播していない」)。
 */
function isResizableNode(node: LayoutNode): boolean {
  // node.symbol はテストの部分 mock では省略されることがある。
  // 未定義なら「固定サイズ (resize不可)」を安全側の既定値にする。
  return node.symbol ? isResizableSymbolType(node.symbol.type, node.symbol.variant) : false;
}
const MIN_SIZE = 8;

export interface SnapGuides {
  x?: number;
  y?: number;
}

export interface InteractionOptions {
  profile: InputProfileJson | undefined;
  /** 図全体の外接矩形。Fit All に使う。 */
  contentRect: Rect;
  /** 初期表示対象が変わったときだけFit Allを再実行する識別子。 */
  viewIdentity?: string;
  /** 選択中の要素の矩形。Fit Selection に使う。 */
  selectionRects: readonly Rect[];
  undo: () => void;
  redo: () => void;
  clearSelection: () => void;
  /** ヒットテスト対象。選択/ドラッグ移動/リサイズ/範囲選択すべてがこれを見る。 */
  flat: readonly LayoutNode[];
  /** 範囲選択の対象。省略時はflatからSymbolだけを抽出する。 */
  marqueeTargets?: readonly LayoutNode[];
  selection: ReadonlySet<string>;
  /** 範囲選択・空白クリックで選択を置き換える。 */
  onSelectionReplace: (ids: string[]) => void;
  /** ドラッグ移動の確定値 (絶対座標)。呼ぶたびに override へ書く (mergeKey で1 Undo に合体)。 */
  onMoveSymbols: (updates: readonly { id: string; x: number; y: number }[]) => void;
  /** リサイズの確定値 (絶対矩形)。 */
  onResizeSymbol: (id: string, rect: Rect) => void;
  /**
   * net segment 単位のヒットテスト対象 (JCT-1、GAP_CLOSURE_IMPLEMENTATION_SPEC.md
   * §13.1)。segment-relative Junction の解決 (routing/orthogonal.ts の
   * junctionPoint()) が各 net の最初の branch しか見ないため、ここも
   * path (= LayoutEdge.paths[0]) 1本だけを対象にする。
   */
  edgeSegments?: readonly { moduleName: string; netName: string; path: readonly Point[] }[];
  /** 右クリックで net segment 上に手動 Junction を追加する (§13.1)。 */
  onAddJunction?: (moduleName: string, netName: string, segment: number, t: number) => void;
  /** 既存の Junction のドラッグ移動用ヒットテスト対象 (§13.2)。現在の解決済み位置。 */
  junctionTargets?: readonly { moduleName: string; netName: string; junctionId: string; at: Point }[];
  /** Junction ドラッグ移動の確定値 (絶対座標)。 */
  onMoveJunction?: (moduleName: string, netName: string, junctionId: string, at: Point) => void;
  onMoveGuide?: (id: string, position: number) => void;
  onMarqueeFeedback?: (feedback: { mode: 'window' | 'crossing'; count: number } | undefined) => void;
  placementGrid?: number;
  snapToGrid?: boolean;
  guides?: readonly GuideJson[];
  snapToGuides?: boolean;
  /** Canvas外のHierarchy Tree行をclient座標から解決する。 */
  resolveHierarchyDropTarget?: (clientX: number, clientY: number) => HierarchyDropTarget | undefined;
  /** Definition所有変更としてDrop可能かをDocument Modelで検証する。 */
  validateHierarchyDrop?: (
    ids: readonly string[],
    targetModuleName: string,
  ) => { valid: boolean; message: string; ignore?: boolean };
  /** MouseUp時に一度だけ階層移動Transactionを確定する。 */
  onHierarchyDrop?: (
    ids: readonly string[],
    targetModuleName: string,
    positions?: readonly { id: string; x: number; y: number }[],
  ) => void;
  /** Canvas→Treeの共有Highlight/Status表示。 */
  onHierarchyDragFeedback?: (feedback: HierarchyDropFeedback | undefined, ids: readonly string[]) => void;
}

export interface HierarchyDropTarget {
  targetModuleName: string;
  label: string;
  targetNodeId?: string;
  rect?: Rect;
}

export interface HierarchyDropFeedback extends HierarchyDropTarget {
  valid: boolean;
  message: string;
}

export interface DragPreview {
  /**
   * ドラッグ中のシンボル id → offset のマップ。
   * NodeView がこれを見て、該当ノードに対して追加の transform を当てる。
   */
  readonly offsets: ReadonlyMap<string, { dx: number; dy: number }>;
}

export interface CanvasInteraction {
  viewport: Viewport;
  tool: Tool;
  /** Canvas 要素に付けるハンドラ一式。 */
  handlers: {
    ref: (el: SVGSVGElement | null) => void;
    onKeyDown: (e: React.KeyboardEvent) => void;
    onWheel: (e: React.WheelEvent) => void;
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onContextMenu: (e: React.MouseEvent) => void;
    /** 実ドラッグが起きた直後の click を1回だけ握りつぶす (capture phase)。 */
    onClickCapture: (e: React.MouseEvent) => void;
  };
  fitAll: () => void;
  /** 現在のViewport中心を基準に1段階拡大する。Document/Undoは変更しない。 */
  zoomIn: () => void;
  /** 現在のViewport中心を基準に1段階縮小する。Document/Undoは変更しない。 */
  zoomOut: () => void;
  /** 指定矩形が確実に見えるようにする。倍率は必要なときだけ緩める。 */
  revealRect: (rect: Rect) => void;
  setTool: (t: Tool) => void;
  /** Zoom Area の途中経過。矩形プレビューの描画に使う。 */
  areaPreview: Rect | undefined;
  /** Zoom Area ドラッグ中の方向。プレビュー表示用。 */
  areaZoomMode: 'in' | 'out' | undefined;
  /** 範囲選択の途中経過。 */
  marqueePreview: Rect | undefined;
  marqueeSelectionMode: 'window' | 'crossing' | undefined;
  /** ドラッグ移動/リサイズ中の Snap Guide。 */
  snapGuides: SnapGuides | undefined;
  /** ドラッグ移動中のシンボル位置プレビュー。視覚的フィードバック用 (ドキュメント変更なし)。 */
  dragPreview: DragPreview | undefined;
  /** Canvas上のExpanded Module FrameへのDrop feedback。 */
  hierarchyDropPreview: HierarchyDropFeedback | undefined;
  /** Junctionドラッグ中の一時位置。pointerupまでDocumentは変更しない。 */
  junctionPreview: { junctionId: string; at: Point } | undefined;
  /** 選択中かつ単一選択のときだけ非 undefined。8 Handle の位置。 */
  resizeHandles: { id: HandleId; rect: Rect }[] | undefined;
  /** ツールバー表示用の倍率 (%)。Canvas 要素がまだ measure されていなければ undefined。 */
  zoomPercent: number | undefined;
}

const SCROLL_STEP = 60;

type DragState =
  | { kind: 'pan'; lastX: number; lastY: number; pointerId: number }
  | { kind: 'area'; startX: number; startY: number; startClientX: number; startClientY: number; pointerId: number; rect: Rect; direction: 'in' | 'out' }
  | {
      kind: 'move';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startModel: { x: number; y: number };
      ids: string[];
      startRects: Map<string, Rect>;
      movedEnough: boolean;
      /** 現在の確定した dx/dy (snap 適用済み)。finishDrag で使う。 */
      currentDx?: number;
      currentDy?: number;
      hierarchyTarget?: HierarchyDropFeedback;
      /**
       * Ctrl/Shift+クリックで「既に選択済みの Symbol」を押した場合の対象 id。
       * pointerdown 時点では選択解除するか (トグル OFF) 未確定 (これから
       * ドラッグするかもしれないため) なので、ここに保持しておき、
       * pointerup 時に movedEnough=false であれば finishDrag でトグル OFF を確定する。
       * pointer capture により native click が Symbol 要素まで届かないため、
       * ネイティブ click ハンドラに委ねられない (Selection ownership は
       * interaction 層側で完結させる)。
       */
      toggleOffId?: string;
    }
  | {
      kind: 'resize';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      id: string;
      handle: HandleId;
      startRect: Rect;
      movedEnough: boolean;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      startModel: { x: number; y: number };
      startClientX: number;
      startClientY: number;
      rect: Rect;
      movedEnough: boolean;
      selectionMode: 'window' | 'crossing';
      selectionOperation: 'replace' | 'add' | 'toggle';
    }
  | {
      kind: 'guideMove';
      pointerId: number;
      guideId: string;
      orientation: GuideJson['orientation'];
      startClientX: number;
      startClientY: number;
      movedEnough: boolean;
      currentPosition?: number;
    }
  | {
      /**
       * 手動 Junction のドラッグ移動 (JCT-1 §13.2)。resize と同じ「id +
       * movedEnough」の形だが、途中経過のプレビュー表示は今回のスコープ外
       * (DiagramView への新規 prop 配線が要る) — pointerup で確定した位置へ
       * 一度だけ反映する (「見た目が追従しないだけの正しいドラッグ移動」)。
       */
      kind: 'junctionMove';
      pointerId: number;
      moduleName: string;
      netName: string;
      junctionId: string;
      startClientX: number;
      startClientY: number;
      movedEnough: boolean;
      /** 直近の pointermove で計算したモデル座標。finishDrag で使う。 */
      currentAt?: Point;
    };

export function useCanvasInteraction(options: InteractionOptions): CanvasInteraction {
  const {
    profile: profileJson,
    contentRect,
    selectionRects,
    undo,
    redo,
    clearSelection,
    flat,
    marqueeTargets,
    selection,
    onSelectionReplace,
    onMoveSymbols,
    onResizeSymbol,
    edgeSegments,
    onAddJunction,
    junctionTargets,
    onMoveJunction,
    onMoveGuide,
    onMarqueeFeedback,
    placementGrid = 10,
    snapToGrid = false,
    guides = [],
    snapToGuides = false,
    resolveHierarchyDropTarget,
    validateHierarchyDrop,
    onHierarchyDrop,
    onHierarchyDragFeedback,
  } = options;

  const profile = useMemo(() => buildProfile(profileJson), [profileJson]);

  const elementRef = useRef<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState<Viewport>(() => ({
    x: contentRect.x,
    y: contentRect.y,
    w: Math.max(contentRect.w, 1),
    h: Math.max(contentRect.h, 1),
  }));
  const [tool, setTool] = useState<Tool>('select');
  const [areaPreview, setAreaPreview] = useState<Rect | undefined>(undefined);
  const [areaZoomMode, setAreaZoomMode] = useState<'in' | 'out' | undefined>(undefined);
  const [marqueePreview, setMarqueePreview] = useState<Rect | undefined>(undefined);
  const [marqueeSelectionMode, setMarqueeSelectionMode] = useState<'window' | 'crossing' | undefined>(undefined);
  const [snapGuides, setSnapGuides] = useState<SnapGuides | undefined>(undefined);
  const [dragPreview, setDragPreview] = useState<DragPreview | undefined>(undefined);
  const [hierarchyDropPreview, setHierarchyDropPreview] = useState<HierarchyDropFeedback | undefined>(undefined);
  const [junctionPreview, setJunctionPreview] = useState<{ junctionId: string; at: Point } | undefined>(undefined);

  /** ドラッグ中の状態。再描画を誘発したくないので ref に置く (state ではなく)。 */
  const drag = useRef<DragState | undefined>(undefined);
  /** 実ドラッグ直後の click を1回だけ握りつぶすためのフラグ。 */
  const suppressClick = useRef(false);
  /** onPointerDown/Move/Up はクロージャで最新値を持てないため ref 経由で読む。 */
  const flatRef = useRef(flat);
  flatRef.current = flat;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const edgeSegmentsRef = useRef(edgeSegments);
  edgeSegmentsRef.current = edgeSegments;
  const junctionTargetsRef = useRef(junctionTargets);
  junctionTargetsRef.current = junctionTargets;

  const viewSize = useCallback(() => {
    const b = elementRef.current?.getBoundingClientRect();
    return { w: b?.width ?? 1, h: b?.height ?? 1 };
  }, []);

  const fitAll = useCallback(() => {
    setViewport(fitTo(contentRect, viewSize()));
  }, [contentRect, viewSize]);

  const zoomInStep = useCallback(() => setViewport((v) => zoomIn(v)), []);
  const zoomOutStep = useCallback(() => setViewport((v) => zoomOut(v)), []);

  // 図が差し替わったら全体表示に戻す。
  // ただし初回マウント直後は Canvas 要素がまだ 0 サイズのことがあり、
  // そこで fit すると縮退した viewBox のまま固まる。実サイズが確定してから
  // 呼び直すために ResizeObserver も併用する。
  const viewIdentity = options.viewIdentity ?? 'default';
  useEffect(() => {
    fitAll();

    const el = elementRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let firstRealSize = true;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      // 0 サイズの通知は無視し、実寸が付いた最初の1回だけ fit し直す
      if (firstRealSize && width > 1 && height > 1) {
        firstRealSize = false;
        fitAll();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewIdentity]);

  /**
   * 対象を画面内へ入れる。既に見えているなら動かさない——
   * Problems を1行ずつ見ていくときに、視点が飛び回ると読みにくい。
   */
  const revealRect = useCallback((rect: Rect) => {
    setViewport((v) => {
      const margin = Math.min(v.w, v.h) * 0.08;
      const visible =
        rect.x >= v.x + margin &&
        rect.y >= v.y + margin &&
        rect.x + rect.w <= v.x + v.w - margin &&
        rect.y + rect.h <= v.y + v.h - margin;
      if (visible) return v;

      // 対象が今の表示範囲に収まらないときだけ引く
      const needW = Math.max(v.w, rect.w * 1.6);
      const needH = Math.max(v.h, rect.h * 1.6);
      return {
        x: rect.x + rect.w / 2 - needW / 2,
        y: rect.y + rect.h / 2 - needH / 2,
        w: needW,
        h: needH,
      };
    });
  }, []);

  const run = useCallback(
    (command: CommandName, anchor?: { x: number; y: number }, delta?: { x: number; y: number }) => {
      switch (command) {
        case 'view.zoomIn':
          setViewport((v) => zoomIn(v, anchor));
          return true;
        case 'view.zoomOut':
          setViewport((v) => zoomOut(v, anchor));
          return true;
        case 'view.fitAll':
          fitAll();
          return true;
        case 'view.fitSelection': {
          const rect = unionRects(selectionRects);
          // 選択が無いときは全体表示へ倒す。何も起きないより分かりやすい
          setViewport(fitTo(rect ?? contentRect, viewSize()));
          return true;
        }
        case 'view.dynamicZoom':
          setViewport((v) => zoomBy(v, delta && delta.y > 0 ? 1 / 1.12 : 1.12, anchor));
          return true;
        case 'view.scrollVertical':
          setViewport((v) => {
            const d = pixelsToModel(v, viewSize(), 0, delta?.y ?? SCROLL_STEP);
            return panBy(v, 0, d.y);
          });
          return true;
        case 'view.scrollHorizontal':
          setViewport((v) => {
            // Shift+Wheel は縦の delta が来るので、それを横移動に読み替える
            const amount = delta?.y ?? delta?.x ?? SCROLL_STEP;
            const d = pixelsToModel(v, viewSize(), amount, 0);
            return panBy(v, d.x, 0);
          });
          return true;
        case 'tool.hand':
          setTool('hand');
          return true;
        case 'tool.zoomArea':
          setTool('zoom-area');
          return true;
        case 'tool.cancel':
          // Tool操作中のEscは選択を維持したままSelectへ戻る。
          // Select中のEscだけは従来どおり選択解除する。
          // 進行中のドラッグはDocument/Undoを変更せずに打ち切る。
          cancelDrag();
          if (tool === 'select') clearSelection();
          setTool('select');
          return true;
        case 'edit.undo':
          undo();
          return true;
        case 'edit.redo':
          redo();
          return true;
        default:
          return false;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [clearSelection, contentRect, fitAll, redo, selectionRects, tool, undo, viewSize],
  );

  /** ドラッグを確定させずに破棄する。Esc / 右クリック共通。Document/Undo は一切変更しない。 */
  const cancelDrag = useCallback(() => {
    const d = drag.current;
    drag.current = undefined;
    setAreaPreview(undefined);
    setMarqueeSelectionMode(undefined);
    setAreaZoomMode(undefined);
    setMarqueePreview(undefined);
    setSnapGuides(undefined);
    setDragPreview(undefined);
    setHierarchyDropPreview(undefined);
    setJunctionPreview(undefined);
    onHierarchyDragFeedback?.(undefined, []);
    if (d) {
      try {
        elementRef.current?.releasePointerCapture(d.pointerId);
      } catch {
        // capture していなければ例外になるが無視してよい
      }
    }
  }, [onHierarchyDragFeedback]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const command = resolveKeyCommand(profile, {
        key: e.key,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        target: e.target,
      });
      if (!command) return;
      if (run(command)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [profile, run],
  );

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      const command = resolveMouseCommand(profile, 'wheel', e);
      if (!command) return;

      const bounds = elementRef.current?.getBoundingClientRect();
      const anchor = bounds
        ? clientToModel(viewport, bounds, e.clientX, e.clientY)
        : undefined;

      if (run(command, anchor, { x: e.deltaX, y: e.deltaY })) {
        e.preventDefault();
      }
    },
    [profile, run, viewport],
  );

  /** 画面 px を今の倍率でモデル単位の長さへ。Handle 当たり判定・Snap 距離に使う。 */
  const pxToModelLength = useCallback(
    (px: number) => {
      const vs = viewSize();
      const scale = Math.min(vs.w > 0 ? viewport.w / vs.w : 1, vs.h > 0 ? viewport.h / vs.h : 1);
      return px * scale;
    },
    [viewport, viewSize],
  );

  const hitTestNode = useCallback((p: { x: number; y: number }): LayoutNode | undefined => {
    const list = flatRef.current;
    // 後ろ (= 描画順で手前) を優先する
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i]!;
      // Synthetic Top ModuleはCanvas全体を覆うため、通常選択対象にすると
      // Frame内の空白Dragをすべて奪ってMarqueeを開始できない。
      // Top Module自体は階層移動/座標移動の対象外でもある。
      if (n.id.startsWith('$module:')) continue;
      const r = n.rect;
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return n;
    }
    return undefined;
  }, []);

  const hitTestModuleDropTarget = useCallback(
    (p: { x: number; y: number }, movingIds: readonly string[]): HierarchyDropTarget | undefined => {
      const candidates = flatRef.current
        .filter((node) => {
          if (movingIds.includes(node.id) || node.kind !== 'module-expanded' || !node.moduleName) return false;
          const r = node.rect;
          return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
        })
        .sort((a, b) => b.depth - a.depth || a.rect.w * a.rect.h - b.rect.w * b.rect.h);
      const node = candidates[0];
      if (!node?.moduleName) return undefined;
      return {
        targetModuleName: node.moduleName,
        label: `${node.instanceName} : ${node.moduleName}`,
        targetNodeId: node.id,
        rect: node.rect,
      };
    },
    [],
  );

  /**
   * net segment のヒットテスト (JCT-1)。すべての edgeSegment 全 segment のうち、
   * `p` から許容距離 (画面 8px 相当) 以内で最も近いものを返す。
   * 一致するものが無ければ undefined (=「単なる crossing」扱いで何もしない、
   * §13.1 の「単なる crossing から Junction を自動生成しない」と同じ精神)。
   */
  const hitTestEdgeSegment = useCallback(
    (
      p: { x: number; y: number },
    ): { moduleName: string; netName: string; segment: number; t: number } | undefined => {
      const list = edgeSegmentsRef.current;
      if (!list || list.length === 0) return undefined;
      const tol = pxToModelLength(8);
      let best:
        | { moduleName: string; netName: string; segment: number; t: number; distSq: number }
        | undefined;

      for (const { moduleName, netName, path } of list) {
        for (let i = 0; i < path.length - 1; i++) {
          const a = path[i]!;
          const b = path[i + 1]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const lenSq = dx * dx + dy * dy;
          const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
          const projX = a.x + dx * t;
          const projY = a.y + dy * t;
          const distSq = (p.x - projX) ** 2 + (p.y - projY) ** 2;
          if (!best || distSq < best.distSq) best = { moduleName, netName, segment: i, t, distSq };
        }
      }

      if (!best || Math.sqrt(best.distSq) > tol) return undefined;
      return { moduleName: best.moduleName, netName: best.netName, segment: best.segment, t: best.t };
    },
    [pxToModelLength],
  );

  /** 既存 Junction マーカーのヒットテスト (JCT-1 §13.2)。画面 8px 相当以内。 */
  const hitTestJunction = useCallback(
    (p: { x: number; y: number }): { moduleName: string; netName: string; junctionId: string } | undefined => {
      const list = junctionTargetsRef.current;
      if (!list || list.length === 0) return undefined;
      const tol = pxToModelLength(8);
      let best: { moduleName: string; netName: string; junctionId: string; distSq: number } | undefined;

      for (const { moduleName, netName, junctionId, at } of list) {
        const distSq = (p.x - at.x) ** 2 + (p.y - at.y) ** 2;
        if (!best || distSq < best.distSq) best = { moduleName, netName, junctionId, distSq };
      }

      if (!best || Math.sqrt(best.distSq) > tol) return undefined;
      return { moduleName: best.moduleName, netName: best.netName, junctionId: best.junctionId };
    },
    [pxToModelLength],
  );

  const hitTestHandle = useCallback(
    (rect: Rect, p: { x: number; y: number }): HandleId | undefined => {
      const tol = pxToModelLength(HANDLE_HIT_PX);
      const points: { id: HandleId; x: number; y: number }[] = [
        { id: 'nw', x: rect.x, y: rect.y },
        { id: 'n', x: rect.x + rect.w / 2, y: rect.y },
        { id: 'ne', x: rect.x + rect.w, y: rect.y },
        { id: 'e', x: rect.x + rect.w, y: rect.y + rect.h / 2 },
        { id: 'se', x: rect.x + rect.w, y: rect.y + rect.h },
        { id: 's', x: rect.x + rect.w / 2, y: rect.y + rect.h },
        { id: 'sw', x: rect.x, y: rect.y + rect.h },
        { id: 'w', x: rect.x, y: rect.y + rect.h / 2 },
      ];
      for (const h of points) {
        if (Math.abs(p.x - h.x) <= tol && Math.abs(p.y - h.y) <= tol) return h.id;
      }
      return undefined;
    },
    [pxToModelLength],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      elementRef.current?.focus();

      // 中ボタンドラッグ、または Hand ツール中の左ドラッグで Pan
      const middle = e.button === 1;
      const handDrag = tool === 'hand' && e.button === 0;
      if (middle || handDrag) {
        const command = middle ? resolveMouseCommand(profile, 'middleDrag', e) : 'view.pan';
        if (command === 'view.pan') {
          drag.current = { kind: 'pan', lastX: e.clientX, lastY: e.clientY, pointerId: e.pointerId };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          e.preventDefault();
          return;
        }
      }

      if (tool === 'zoom-area' && e.button === 0) {
        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        const rect: Rect = { x: p.x, y: p.y, w: 0, h: 0 };
        drag.current = { kind: 'area', startX: p.x, startY: p.y, startClientX: e.clientX, startClientY: e.clientY, pointerId: e.pointerId, rect, direction: 'in' };
        setAreaPreview(rect);
        setAreaZoomMode('in');
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      if ((tool !== 'select' && tool !== 'range-select') || e.button !== 0) return;

      const bounds = elementRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
      const sel = selectionRef.current;

      // 単一選択中は Resize Handle を最優先で判定する
      if (sel.size === 1) {
        const onlyId = [...sel][0]!;
        const node = flatRef.current.find((n) => n.id === onlyId);
        if (node && isResizableNode(node)) {
          const handle = hitTestHandle(node.rect, p);
          if (handle) {
            drag.current = {
              kind: 'resize',
              pointerId: e.pointerId,
              startClientX: e.clientX,
              startClientY: e.clientY,
              id: node.id,
              handle,
              startRect: node.rect,
              movedEnough: false,
            };
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            e.preventDefault();
            return;
          }
        }
      }

      // Junction マーカーは Symbol より優先する (小さい丸なので、重なったときは
      // 「Junction をつまんだ」という意図の方が濃い)。
      if (onMoveJunction) {
        const junctionHit = hitTestJunction(p);
        if (junctionHit) {
          drag.current = {
            kind: 'junctionMove',
            pointerId: e.pointerId,
            moduleName: junctionHit.moduleName,
            netName: junctionHit.netName,
            junctionId: junctionHit.junctionId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            movedEnough: false,
          };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          e.preventDefault();
          return;
        }
      }

      const guideHit = guides.find((guide) => Math.abs((guide.orientation === 'vertical' ? p.x : p.y) - guide.position) <= pxToModelLength(8));
      if (guideHit && onMoveGuide) {
        drag.current = {
          kind: 'guideMove', pointerId: e.pointerId, guideId: guideHit.id, orientation: guideHit.orientation,
          startClientX: e.clientX, startClientY: e.clientY, movedEnough: false, currentPosition: guideHit.position,
        };
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      const hit = hitTestNode(p);
      if (hit) {
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;
        const alreadySelected = sel.has(hit.id);

        if (additive && !alreadySelected) {
          // Shift/Ctrl+クリックでの追加は既存の Click ハンドラに任せる。
          // ドラッグは開始しない (意図しない移動を避ける)
          return;
        }

        const ids = additive && alreadySelected ? [...sel] : [hit.id];
        if (!additive && !alreadySelected) onSelectionReplace(ids);

        const startRects = new Map<string, Rect>();
        for (const id of ids) {
          const n = flatRef.current.find((x) => x.id === id);
          if (n) startRects.set(id, n.rect);
        }

        drag.current = {
          kind: 'move',
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startModel: p,
          ids,
          startRects,
          movedEnough: false,
          toggleOffId: additive && alreadySelected ? hit.id : undefined,
        };
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      // 空白: 範囲選択を開始する
      drag.current = {
        kind: 'marquee',
        pointerId: e.pointerId,
        startModel: p,
        startClientX: e.clientX,
        startClientY: e.clientY,
        rect: { x: p.x, y: p.y, w: 0, h: 0 },
        movedEnough: false,
        selectionMode: 'window',
        selectionOperation: e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : 'replace',
      };
      setMarqueePreview(undefined);
      setMarqueeSelectionMode('window');
      onMarqueeFeedback?.({ mode: 'window', count: 0 });
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    },
    [profile, tool, viewport, hitTestHandle, hitTestNode, hitTestJunction, onSelectionReplace, onMoveJunction, onMarqueeFeedback],
  );

  /** 他ノードの辺・中心線への吸着。dx/dy を調整済みの値で返す。 */
  const snapDelta = useCallback(
    (movingIds: readonly string[], rect: Rect, dx: number, dy: number): { dx: number; dy: number; guides: SnapGuides } => {
      const tol = pxToModelLength(SNAP_PX);
      const others = flatRef.current.filter((n) => !movingIds.includes(n.id));
      const targetX = rect.x + dx;
      const targetY = rect.y + dy;
      const candidatesX = [targetX, targetX + rect.w / 2, targetX + rect.w];
      const candidatesY = [targetY, targetY + rect.h / 2, targetY + rect.h];

      let bestDx: number | undefined;
      let guideX: number | undefined;
      let bestDy: number | undefined;
      let guideY: number | undefined;

      for (const o of others) {
        const linesX = [o.rect.x, o.rect.x + o.rect.w / 2, o.rect.x + o.rect.w];
        const linesY = [o.rect.y, o.rect.y + o.rect.h / 2, o.rect.y + o.rect.h];
        for (const cx of candidatesX) {
          for (const lx of linesX) {
            const diff = lx - cx;
            if (Math.abs(diff) <= tol && (bestDx === undefined || Math.abs(diff) < Math.abs(bestDx))) {
              bestDx = diff;
              guideX = lx;
            }
          }
        }
        for (const cy of candidatesY) {
          for (const ly of linesY) {
            const diff = ly - cy;
            if (Math.abs(diff) <= tol && (bestDy === undefined || Math.abs(diff) < Math.abs(bestDy))) {
              bestDy = diff;
              guideY = ly;
            }
          }
        }
      }

      let resultDx = dx + (bestDx ?? 0);
      let resultDy = dy + (bestDy ?? 0);
      let guideSnapX: number | undefined;
      let guideSnapY: number | undefined;
      if (snapToGuides) {
        const guideResult = snapRectToGuides(rect, dx, dy, guides, tol);
        resultDx = guideResult.x !== undefined ? guideResult.dx : resultDx;
        resultDy = guideResult.y !== undefined ? guideResult.dy : resultDy;
        guideSnapX = guideResult.x;
        guideSnapY = guideResult.y;
      }
      if (snapToGrid && placementGrid > 0) {
        if (guideSnapX === undefined) resultDx = Math.round((rect.x + resultDx) / placementGrid) * placementGrid - rect.x;
        if (guideSnapY === undefined) resultDy = Math.round((rect.y + resultDy) / placementGrid) * placementGrid - rect.y;
      }
      return { dx: resultDx, dy: resultDy, guides: { x: guideSnapX ?? guideX, y: guideSnapY ?? guideY } };
    },
    [guides, placementGrid, pxToModelLength, snapToGrid, snapToGuides],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;

      if (d.kind === 'pan') {
        const delta = pixelsToModel(viewport, viewSize(), e.clientX - d.lastX, e.clientY - d.lastY);
        setViewport((v) => panBy(v, -delta.x, -delta.y));
        drag.current = { ...d, lastX: e.clientX, lastY: e.clientY };
        return;
      }

      if (d.kind === 'area') {
        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        const rect: Rect = {
          x: Math.min(d.startX, p.x),
          y: Math.min(d.startY, p.y),
          w: Math.abs(p.x - d.startX),
          h: Math.abs(p.y - d.startY),
        };
        const direction = e.clientX - d.startClientX >= 0 ? 'in' : 'out';
        drag.current = { ...d, rect, direction };
        setAreaPreview(rect);
        setAreaZoomMode(direction);
        return;
      }

      const screenMoved = Math.max(
        Math.abs(e.clientX - ('startClientX' in d ? d.startClientX : e.clientX)),
        Math.abs(e.clientY - ('startClientY' in d ? d.startClientY : e.clientY)),
      );
      const movedEnough = screenMoved >= DRAG_THRESHOLD_PX;

      if (d.kind === 'move') {
        const updated = { ...d, movedEnough: d.movedEnough || movedEnough };
        if (!movedEnough) {
          drag.current = updated;
          return;
        }

        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) {
          drag.current = updated;
          return;
        }
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        const rawDx = p.x - d.startModel.x;
        const rawDy = p.y - d.startModel.y;

        // Snap は先頭 id の矩形を基準に判定する (複数選択でも1つの吸着基準に揃える)
        const first = d.ids[0];
        const firstRect = first ? d.startRects.get(first) : undefined;
        const snapped = firstRect ? snapDelta(d.ids, firstRect, rawDx, rawDy) : { dx: rawDx, dy: rawDy, guides: {} };
        setSnapGuides(snapped.guides.x !== undefined || snapped.guides.y !== undefined ? snapped.guides : undefined);

        const externalTarget = resolveHierarchyDropTarget?.(e.clientX, e.clientY);
        const canvasTarget = hitTestModuleDropTarget(p, d.ids);
        const target = externalTarget ?? canvasTarget;
        let hierarchyTarget: HierarchyDropFeedback | undefined;
        if (target && validateHierarchyDrop) {
          const validation = validateHierarchyDrop(d.ids, target.targetModuleName);
          if (!validation.ignore) {
            hierarchyTarget = { ...target, valid: validation.valid, message: validation.message };
          }
        }

        // Update drag state with current offset/Drop target for finishDrag
        drag.current = { ...updated, currentDx: snapped.dx, currentDy: snapped.dy, hierarchyTarget };
        setHierarchyDropPreview(hierarchyTarget?.rect ? hierarchyTarget : undefined);
        onHierarchyDragFeedback?.(hierarchyTarget, d.ids);

        // Update preview offsets for visual feedback during drag (no document mutation)
        const offsets = new Map<string, { dx: number; dy: number }>();
        for (const id of d.ids) {
          offsets.set(id, { dx: snapped.dx, dy: snapped.dy });
        }
        setDragPreview({ offsets });
        return;
      }

      if (d.kind === 'resize') {
        drag.current = { ...d, movedEnough: d.movedEnough || movedEnough };
        if (!movedEnough) return;

        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        const rect = applyHandle(d.startRect, d.handle, p);
        onResizeSymbol(d.id, rect);
        return;
      }

      if (d.kind === 'marquee') {
        const updated = { ...d, movedEnough: d.movedEnough || movedEnough };
        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) {
          drag.current = updated;
          return;
        }
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        const rect: Rect = {
          x: Math.min(d.startModel.x, p.x),
          y: Math.min(d.startModel.y, p.y),
          w: Math.abs(p.x - d.startModel.x),
          h: Math.abs(p.y - d.startModel.y),
        };
        const selectionMode = e.clientX - d.startClientX >= 0 ? 'window' : 'crossing';
        drag.current = { ...updated, rect, selectionMode };
        setMarqueePreview(rect);
        setMarqueeSelectionMode(selectionMode);
        const targets = marqueeTargets ?? flatRef.current.filter((node) => node.kind === undefined || node.kind === 'symbol');
        const count = targets.filter((node) => selectionMode === 'window' ? rectContains(rect, node.rect) : rectsIntersect(rect, node.rect)).length;
        onMarqueeFeedback?.({ mode: selectionMode, count });
      }

      if (d.kind === 'junctionMove') {
        // editCircuit() は mergeKey を持たないため (Junction 1回のドラッグが
        // pointermove の数だけ Undo entry になってしまう)、resize と違って
        // 途中経過では書き込まず、最新のモデル座標だけ追跡して finishDrag で
        // 一度だけ確定する。見た目の追従は今回のスコープ外
        // (このファイル冒頭の DragState コメント参照)。
        const bounds = elementRef.current?.getBoundingClientRect();
        const currentAt = bounds ? clientToModel(viewport, bounds, e.clientX, e.clientY) : d.currentAt;
        drag.current = { ...d, movedEnough: d.movedEnough || movedEnough, currentAt };
        if (currentAt) setJunctionPreview({ junctionId: d.junctionId, at: currentAt });
      }
      if (d.kind === 'guideMove') {
        const bounds = elementRef.current?.getBoundingClientRect();
        if (!bounds) return;
        const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
        drag.current = { ...d, movedEnough: d.movedEnough || movedEnough, currentPosition: d.orientation === 'vertical' ? p.x : p.y };
      }
    },
    [
      viewport,
      viewSize,
      snapDelta,
      onResizeSymbol,
      guides,
      onMoveGuide,
      marqueeTargets,
      onMarqueeFeedback,
      resolveHierarchyDropTarget,
      hitTestModuleDropTarget,
      validateHierarchyDrop,
      onHierarchyDragFeedback,
    ],
  );

  /** Zoom Area のドラッグを確定させる。ref の値を直接使い、state の取り残しに依存しない。 */
  const commitAreaDrag = useCallback(
    (d: Extract<DragState, { kind: 'area' }>) => {
      if (d.rect.w > 2 && d.rect.h > 2) {
        setViewport(directionalZoom(viewport, d.rect, viewSize(), d.direction));
      }
      setAreaPreview(undefined);
      setAreaZoomMode(undefined);
    },
    [viewSize, viewport],
  );

  const commitMarquee = useCallback(
    (d: Extract<DragState, { kind: 'marquee' }>) => {
      setMarqueePreview(undefined);
      setMarqueeSelectionMode(undefined);
      if (!d.movedEnough) {
        // 実質クリックだった。空白クリックとして選択解除する
        onSelectionReplace([]);
        onMarqueeFeedback?.(undefined);
        return;
      }
      const targets = marqueeTargets ?? flatRef.current.filter((node) => node.kind === undefined || node.kind === 'symbol');
      const hits = targets
        .filter((node) => d.selectionMode === 'window' ? rectContains(d.rect, node.rect) : rectsIntersect(d.rect, node.rect))
        .map((node) => node.id);
      const current = new Set(selectionRef.current);
      if (d.selectionOperation === 'add') hits.forEach((id) => current.add(id));
      else if (d.selectionOperation === 'toggle') hits.forEach((id) => current.has(id) ? current.delete(id) : current.add(id));
      else onSelectionReplace(hits);
      if (d.selectionOperation !== 'replace') onSelectionReplace([...current]);
      onMarqueeFeedback?.(undefined);
    },
    [marqueeTargets, onMarqueeFeedback, onSelectionReplace],
  );

  const finishDrag = useCallback(
    (d: DragState) => {
      if (d.kind === 'area') {
        commitAreaDrag(d);
      } else if (d.kind === 'marquee') {
        if (d.movedEnough) suppressClick.current = true;
        commitMarquee(d);
      } else if (d.kind === 'move') {
        if (d.movedEnough) {
          suppressClick.current = true;
          if (d.hierarchyTarget) {
            if (d.hierarchyTarget.valid && onHierarchyDrop) {
              const positions = d.hierarchyTarget.rect && d.currentDx !== undefined && d.currentDy !== undefined
                ? d.ids
                    .map((id) => {
                      const start = d.startRects.get(id);
                      return start ? { id, x: start.x + d.currentDx!, y: start.y + d.currentDy! } : undefined;
                    })
                    .filter((value): value is { id: string; x: number; y: number } => value !== undefined)
                : undefined;
              onHierarchyDrop(d.ids, d.hierarchyTarget.targetModuleName, positions);
            }
          // Commit the final position to document state only on pointerup.
          // A valid hierarchy Drop takes precedence over ordinary XY move.
          } else if (d.currentDx !== undefined && d.currentDy !== undefined) {
            const updates = d.ids
              .map((id) => {
                const start = d.startRects.get(id);
                if (!start) return undefined;
                return { id, x: start.x + d.currentDx!, y: start.y + d.currentDy! };
              })
              .filter((u): u is { id: string; x: number; y: number } => u !== undefined);
            onMoveSymbols(updates);
          }
        } else if (d.toggleOffId !== undefined) {
          // 実質クリックだった (Ctrl/Shift+クリックで選択済み Symbol を押した場合)。
          // Native click は pointer capture で届かないため、ここでトグル OFF を確定する。
          const next = [...selectionRef.current].filter((id) => id !== d.toggleOffId);
          onSelectionReplace(next);
        }
        setSnapGuides(undefined);
        setDragPreview(undefined);
        setHierarchyDropPreview(undefined);
        onHierarchyDragFeedback?.(undefined, []);
      } else if (d.kind === 'resize') {
        if (d.movedEnough) suppressClick.current = true;
        setSnapGuides(undefined);
      } else if (d.kind === 'junctionMove') {
        setJunctionPreview(undefined);
        if (d.movedEnough) {
          suppressClick.current = true;
          if (d.currentAt) onMoveJunction?.(d.moduleName, d.netName, d.junctionId, d.currentAt);
        }
      } else if (d.kind === 'guideMove') {
        if (d.movedEnough && d.currentPosition !== undefined) {
          suppressClick.current = true;
          onMoveGuide?.(d.guideId, d.currentPosition);
        }
      }
    },
    [commitAreaDrag, commitMarquee, onMoveSymbols, onMoveJunction, onMoveGuide, onHierarchyDrop, onHierarchyDragFeedback],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      drag.current = undefined;
      finishDrag(d);
    },
    [finishDrag],
  );

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      e.stopPropagation();
    }
  }, []);

  /** 右クリックでキャンセル。ドラッグ中でなくても Zoom Area ツール自体を抜ける。 */
  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (drag.current || tool === 'zoom-area') {
        e.preventDefault();
        cancelDrag();
        setTool('select');
        return;
      }

      // JCT-1 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §13.1): net segment を右クリック
      // すると、その位置へ手動 Junction を追加する。ダブルクリックではなく右クリック
      // にしたのは、子要素の native dblclick が setPointerCapture の retarget で
      // 届かない (このファイル冒頭のコメント、および P0 selection の教訓と同じ理由) ため —
      // 選択と同じく、hit-test は interaction 層 (ここ) で完結させる。
      if (tool === 'select' && onAddJunction) {
        const bounds = elementRef.current?.getBoundingClientRect();
        if (bounds) {
          const p = clientToModel(viewport, bounds, e.clientX, e.clientY);
          const hit = hitTestEdgeSegment(p);
          if (hit) {
            e.preventDefault();
            onAddJunction(hit.moduleName, hit.netName, hit.segment, hit.t);
          }
        }
      }
    },
    [cancelDrag, tool, onAddJunction, viewport, hitTestEdgeSegment],
  );

  // setPointerCapture の retarget に頼り切らず、window レベルでも
  // pointerup/pointercancel を拾ってドラッグを確実に閉じる。
  // Canvas の外で離した、タブ切り替えで cancel が飛んだ、を両方カバーする。
  useEffect(() => {
    const finish = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      drag.current = undefined;
      finishDrag(d);
    };
    const cancel = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      cancelDrag();
    };

    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [finishDrag, cancelDrag]);

  const ref = useCallback((el: SVGSVGElement | null) => {
    elementRef.current = el;
  }, []);

  /** ツールバーの倍率表示用。「画面 px ÷ viewport のモデル幅」を百分率にしたもの (1 モデル単位 = 1px を 100% とする)。 */
  const zoomPercent = useMemo(() => {
    const vs = viewSize();
    if (vs.w <= 0 || viewport.w <= 0) return undefined;
    return (vs.w / viewport.w) * 100;
  }, [viewport, viewSize]);

  const resizeHandles = useMemo(() => {
    if (tool !== 'select' || selection.size !== 1) return undefined;
    const onlyId = [...selection][0]!;
    const node = flat.find((n) => n.id === onlyId);
    if (!node || !isResizableNode(node)) return undefined;
    const r = node.rect;
    const list: { id: HandleId; rect: Rect }[] = (
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as HandleId[]
    ).map((id) => ({ id, rect: handleRect(r, id) }));
    return list;
  }, [tool, selection, flat]);

  return {
    viewport,
    tool,
    handlers: { ref, onKeyDown, onWheel, onPointerDown, onPointerMove, onPointerUp, onContextMenu, onClickCapture },
    fitAll,
    zoomIn: zoomInStep,
    zoomOut: zoomOutStep,
    revealRect,
    setTool,
    areaPreview,
    marqueeSelectionMode,
    marqueePreview,
    snapGuides,
    dragPreview,
    areaZoomMode,
    hierarchyDropPreview,
    junctionPreview,
    resizeHandles,
    zoomPercent,
  };
}

function rectContains(container: Rect, item: Rect): boolean {
  return (
    item.x >= container.x &&
    item.y >= container.y &&
    item.x + item.w <= container.x + container.w &&
    item.y + item.h <= container.y + container.h
  );
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Handle 位置の可視化用の小さな矩形 (中心が Handle 座標)。描画側でサイズを決める。 */
function handleRect(rect: Rect, handle: HandleId): Rect {
  const { x, y } = handlePoint(rect, handle);
  return { x, y, w: 0, h: 0 };
}

function handlePoint(rect: Rect, handle: HandleId): { x: number; y: number } {
  switch (handle) {
    case 'nw':
      return { x: rect.x, y: rect.y };
    case 'n':
      return { x: rect.x + rect.w / 2, y: rect.y };
    case 'ne':
      return { x: rect.x + rect.w, y: rect.y };
    case 'e':
      return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
    case 'se':
      return { x: rect.x + rect.w, y: rect.y + rect.h };
    case 's':
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
    case 'sw':
      return { x: rect.x, y: rect.y + rect.h };
    case 'w':
      return { x: rect.x, y: rect.y + rect.h / 2 };
  }
}

/** Handle をドラッグしたときの新しい矩形。反対側の辺/角を固定する。 */
function applyHandle(start: Rect, handle: HandleId, p: { x: number; y: number }): Rect {
  let { x, y, w, h } = start;
  const right = start.x + start.w;
  const bottom = start.y + start.h;

  if (handle.includes('w')) {
    x = Math.min(p.x, right - MIN_SIZE);
    w = right - x;
  }
  if (handle.includes('e')) {
    w = Math.max(MIN_SIZE, p.x - start.x);
  }
  if (handle.includes('n')) {
    y = Math.min(p.y, bottom - MIN_SIZE);
    h = bottom - y;
  }
  if (handle.includes('s')) {
    h = Math.max(MIN_SIZE, p.y - start.y);
  }

  return { x, y, w, h };
}
