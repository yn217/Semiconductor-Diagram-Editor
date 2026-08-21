/**
 * JSON ファイルに対応する型 (circuit / drawing / user-overrides / project)。
 *
 * スキーマがどれも `additionalProperties: true` なので、型は既知のキーを説明する
 * だけで、未知のキーは各インターフェースの index signature で通す。マージ層は
 * 未知のキーも保存するため、往復 (round trip) で情報が落ちない。
 */

// ---------------------------------------------------------------- 基本

export type Unit = 'pt' | 'px' | '%';

/** 仕様書 §7.1: 間隔・余白は auto か fixed。fixed は value と unit を持つ。 */
export interface Measure {
  mode: 'auto' | 'fixed';
  value?: number;
  minimum?: number;
  maximum?: number;
  unit?: Unit;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  w: number;
  h: number;
}

/**
 * Symbol の実形状 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §5.1)。
 *
 * `SymbolDef.geometry()` が返すときはローカル座標 (シンボル自身の 0,0 起点)。
 * GeometryEngine が絶対座標化した後は同じ shape を図座標系で保持する
 * (回転を持たないため、変換は平行移動+等方スケールのみで済む)。
 */
export type GeometryShape =
  | { kind: 'rect'; rect: Rect; radius?: number }
  | { kind: 'circle'; center: Point; radius: number }
  | { kind: 'polygon'; points: Point[] }
  | { kind: 'path'; d: string };

export type Direction = 'input' | 'output' | 'inout';

export type Side = 'left' | 'right' | 'top' | 'bottom' | 'bottom-left' | 'bottom-right';

/** 仕様書 §4.4。role は自由文字列だが、既知の値は描画と CDC 解析が特別扱いする。 */
export type PortRole =
  | 'data'
  | 'clock'
  | 'reset'
  | 'select'
  | 'enable'
  | 'test-enable'
  | (string & {});

export type SymbolType =
  | 'module'
  | 'ff'
  | 'logic'
  | 'mux'
  | 'memory'
  | 'clock'
  | 'cdc'
  | 'io'
  | 'junction'
  | 'region'
  | 'bus'
  | 'legend'
  | 'constant'
  | 'symbol-array'
  | 'generated-circuit'
  | 'arithmetic'
  | 'comparator'
  | 'interconnect'
  | 'prefix-network'
  | 'structural'
  | 'custom';

/** 仕様書 §5.1 */
export type ModulePresentationMode =
  | 'collapsed'
  | 'expanded'
  | 'expanded-depth'
  | 'inline'
  | 'blackbox';

/** 仕様書 §5.2 */
export type DetailLevel = 'concept' | 'architecture' | 'rtl' | 'gate';

/** 仕様書 §10: 論理接続は保持したまま表示だけ落とす。 */
export type SignalVisibility = 'full' | 'port-only' | 'hidden';

// ---------------------------------------------------------------- drawing-defaults.json (continued)

/** 制約タイプの列挙値。型とzod スキーマの両方の Source of Truth として使用。 */
export const CONSTRAINT_TYPES = [
  'align',
  'distribute',
  'size',
  'position',
  'order',
  'contain',
  'content-padding',
  'edge-distance',
  'same-size',
  'grid',
  'avoid-overlap',
  'prefix-grid',
  'match-axis-position',
  'route-via',
  'port-side',
  'aspect-ratio',
] as const;

// ---------------------------------------------------------------- circuit.json

export interface PortJson {
  name: string;
  displayName?: string;
  direction: Direction;
  /** 数値、または `WIDTH-1:0` のようなパラメータ式。 */
  width?: number | string;
  range?: { msb: number | string; lsb: number | string };
  role?: PortRole;
  side?: Side;
  order?: number;
  activeLevel?: 'high' | 'low';
  [k: string]: unknown;
}

export interface SymbolJson {
  id: string;
  type: SymbolType;
  variant?: string;
  instanceName: string;
  /** type: 'module' のとき、参照先 Module Definition。 */
  moduleName?: string;
  moduleDefinition?: string;
  properties?: Record<string, unknown>;
  /** 明示的なポート定義。省略時は Symbol ライブラリが props から導出する。 */
  ports?: PortJson[];
  presentation?: SymbolPresentationJson;
  displayOverrides?: Record<string, unknown>;
  /** マージ時にこのエンティティを削除する (仕様書 §3.1)。 */
  $delete?: boolean;
  enabled?: boolean;
  [k: string]: unknown;
}

export interface SymbolPresentationJson {
  mode?: ModulePresentationMode;
  depth?: number;
  detailLevel?: DetailLevel;
  showModuleName?: boolean;
  showInstanceName?: boolean;
  [k: string]: unknown;
}

export interface NetJson {
  name: string;
  width?: number | string;
  role?: PortRole;
  /** `instanceName.portName` または `$self.portName`。bit/range 添字を許可。 */
  endpoints: string[];
  /** 手動 Waypoint (仕様書 §7.4)。 */
  waypoints?: Point[];
  /** Per-net visual route style; absent uses drawing.layout.routing.style. */
  routeStyle?: 'orthogonal' | 'direct' | 'polyline';
  junctions?: JunctionJson[];
  $delete?: boolean;
  enabled?: boolean;
  arrow?: 'none' | 'start' | 'end' | 'both';
  arrowSize?: number;
  /** Presentation-only high-bandwidth link styling. */
  throughput?: string;
  visualStrokeWidth?: number;
  visualStroke?: string;
  throughputOffset?: Point;
  [k: string]: unknown;
}

export type JunctionPositionMode =
  | 'auto'
  | 'segment-relative'
  | 'entity-relative'
  | 'port-relative'
  | 'absolute';

export interface JunctionJson {
  id: string;
  mode?: JunctionPositionMode;
  at?: Point;
  /** segment-relative: 何番目のセグメントの何割の位置か。 */
  segment?: number;
  t?: number;
  /** entity-relative / port-relative: 基準エンティティと相対オフセット。 */
  relativeTo?: string;
  offset?: Point;
  $delete?: boolean;
  [k: string]: unknown;
}

export interface ClockDomainJson {
  id: string;
  /** クロック源の端点表記。例: `$self.clk_a`。 */
  clock: string;
  displayName?: string;
  color?: string;
  $delete?: boolean;
  [k: string]: unknown;
}

/**
 * Waiver は種別 (CDC path / 重なり pair) によらず circuit.waivers に統一して格納する
 * (仕様書拡張: Circuit/Drawing/Constraints/Overrides の責務を重複させないため)。
 * CDC は `path`、重なりは `path` の先頭2要素をpairとして解釈する (`layout/layout.ts` の
 * `overlapWaiversOf` を参照)。
 */
export interface WaiverJson {
  id: string;
  /** 仕様書 §9: Waiver は Path 限定。 */
  path?: string[];
  from?: string;
  to?: string;
  code?: string;
  /** 理由は必須。空なら Waiver を適用せず警告する。 */
  reason?: string;
  /** Waiver の適用範囲の説明 (任意)。 */
  scope?: string;
  /** ISO 日付。過ぎたら無効として扱ってよい (UI 側で警告する用)。 */
  expiry?: string;
  /** 作成者 (任意)。 */
  author?: string;
  $delete?: boolean;
  [k: string]: unknown;
}

export interface ModuleDefinitionJson {
  moduleName: string;
  displayName?: string;
  ports: PortJson[];
  symbols: SymbolJson[];
  nets: NetJson[];
  busCompositions?: BusCompositionJson[];
  $delete?: boolean;
  [k: string]: unknown;
}

export interface BusCompositionJson {
  id: string;
  kind: 'concat' | 'split' | 'tap';
  destination: string;
  destinationWidth: number;
  mappings: Array<{ source: string; sourceWidth: number; msb: number; lsb: number }>;
  requireComplete?: boolean;
}

export interface CircuitJson {
  format?: string;
  version?: string;
  topModule: string;
  clockDomains?: ClockDomainJson[];
  moduleDefinitions: ModuleDefinitionJson[];
  waivers?: WaiverJson[];
  [k: string]: unknown;
}

// ---------------------------------------------------------------- drawing-defaults.json

export type ConstraintType = typeof CONSTRAINT_TYPES[number];

export type ConstraintStrength = 'required' | 'strong' | 'preferred' | 'weak' | 'disabled';

export interface SelectorJson {
  scope?: 'document' | 'diagram' | 'module-definition' | 'instance' | 'entities';
  target?: string;
  symbolTypes?: string[];
  entities?: string[];
  matchMode?: 'dynamic' | 'snapshot';
  [k: string]: unknown;
}

export interface ConstraintJson {
  id: string;
  type: ConstraintType;
  selector?: SelectorJson;
  entities?: string[];
  enabled?: boolean;
  strength?: ConstraintStrength;
  priority?: number;
  $delete?: boolean;
  [k: string]: unknown;
}

export interface EdgeMeasures {
  top?: Measure;
  right?: Measure;
  bottom?: Measure;
  left?: Measure;
}

export interface DrawingJson {
  format?: string;
  version?: string;
  canvas?: {
    grid?: number;
    snap?: boolean;
    placementGrid?: number;
    routingGrid?: number;
    background?: string;
    [k: string]: unknown;
  };
  /** 表示設定。論理回路・Routing Gridとは独立したUI状態。 */
  view?: {
    showGrid?: boolean;
    snapToGrid?: boolean;
    showGuides?: boolean;
    snapToGuides?: boolean;
    showRulers?: boolean;
    [k: string]: unknown;
  };
  guides?: GuideJson[];
  /** 手動編集用の独立Layer Stack。回路階層とは別の表示・編集階層。 */
  layers?: DrawingLayerJson[];
  activeLayerId?: string;
  /** 保存済みの描画Geometry。manual modeではこの値を正本として扱う。 */
  moduleFrames?: DrawingGeometryJson[];
  symbolPlacements?: DrawingGeometryJson[];
  portPlacements?: DrawingPortPlacementJson[];
  netRoutes?: DrawingNetRouteJson[];
  /** Free presentation text/callouts. These are not electrical net labels. */
  labels?: DrawingAnnotationJson[];
  /** Embedded/local presentation assets. Assets never create circuit connectivity. */
  assets?: DrawingAssetJson[];
  /** Presentation-only shared bus/backplane objects. */
  sharedBuses?: DrawingSharedBusJson[];
  /** Presentation-only PowerPoint-like shapes. */
  shapes?: DrawingShapeJson[];
  /** Presentation-only structured table/block primitives. */
  structuredBlocks?: DrawingStructuredBlockJson[];
  /** Presentation grouping, independent from circuit hierarchy. */
  groups?: DrawingGroupJson[];
  /** Presentation-only repeated visual stack; does not create circuit instances. */
  stacks?: DrawingStackJson[];
  /** Net/signal labels are presentation-only and never affect connectivity. */
  netLabels?: DrawingNetLabelJson[];
  module?: {
    contentPadding?: EdgeMeasures;
    labels?: { showModuleName?: boolean; showInstanceName?: boolean; [k: string]: unknown };
    /** content-padding が溢れたときの挙動 (仕様書 §7.3)。 */
    overflow?: 'expand-container' | 'reflow' | 'report-conflict';
    [k: string]: unknown;
  };
  modulePorts?: {
    presentation?: 'inset-tab' | 'edge' | 'external';
    attachment?: { mode?: 'flush' | 'gap'; gap?: number; unit?: Unit };
    marker?: { width?: number; depth?: number; unit?: Unit };
    labels?: { show?: boolean; position?: 'inside' | 'outside'; distance?: number; orientation?: 'auto' | 'horizontal' | 'vertical'; unit?: Unit };
    [k: string]: unknown;
  };
  symbols?: {
    fontFamily?: string;
    fontSize?: number;
    defaultSize?: { mode?: 'percent' | 'absolute'; scale?: number; w?: number; h?: number };
    aspectRatio?: { mode?: 'preserve' | 'ignore' | 'custom'; value?: number };
    logicStandard?: 'ieee-distinctive' | 'ieee-rectangular';
    mux?: { width?: number; height?: number; unit?: Unit; aspectRatio?: number };
    [k: string]: unknown;
  };
  logicGates?: {
    internalLabel?: { show?: boolean; fontSize?: Measure };
    [k: string]: unknown;
  };
  layout?: {
    mode?: 'auto' | 'manual';
    routing?: {
      style?: 'orthogonal' | 'direct';
      mode?: 'auto' | 'manual';
      avoidSymbols?: boolean;
      /** 仕様書 §7.4: 交差だけでは接続を意味しない。 */
      crossingMeansConnection?: boolean;
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  junctions?: {
    show?: boolean;
    shape?: 'circle' | 'square';
    diameter?: number;
    unit?: Unit;
    [k: string]: unknown;
  };
  /** role ごとの表示レベル (仕様書 §10)。 */
  signalVisibility?: Record<string, SignalVisibility>;
  renderPolicy?: {
    mode?: 'best-effort' | 'strict';
    continueOnError?: boolean;
    skipInvalidEntities?: boolean;
    skipInvalidConnections?: boolean;
    skipInvalidConstraints?: boolean;
    showErrorPlaceholders?: boolean;
    preserveLastValidRender?: boolean;
    [k: string]: unknown;
  };
  checks?: {
    cdc?: {
      enabled?: boolean;
      reconvergence?: { enabled?: boolean; maximumDepth?: number };
      combinationalLogicBetweenFlipFlops?: {
        sourceToFirstStage?: { severity?: Severity };
        betweenSynchronizerStages?: { severity?: Severity };
      };
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  inputProfile?: InputProfileJson;
  layoutConstraints?: ConstraintJson[];
  /** Symbol id をキーにした個別上書き。 */
  symbolOverrides?: Record<string, Record<string, unknown>>;
  /** Module Definition 名をキーにした上書き。 */
  moduleOverrides?: Record<string, Record<string, unknown>>;
  /** Net 名をキーにした layout.json 由来の手動 Waypoint 上書き (load.ts が layout.json から集約する)。 */
  layoutNetOverrides?: Record<string, { x: number; y: number }[]>;
  [k: string]: unknown;
}

export interface DrawingLayerJson {
  id: string;
  name: string;
  order: number;
  visible?: boolean;
  locked?: boolean;
  parentId?: string;
  type?: 'layer' | 'group';
}

export interface DrawingGeometryJson {
  id: string;
  visible?: boolean;
  layerId?: string;
  instanceId?: string;
  moduleId?: string;
  geometry: { x: number; y: number; width: number; height: number; rotation?: number };
  zIndex?: number;
}

export interface DrawingAnnotationJson extends DrawingGeometryJson {
  kind?: 'text' | 'line' | 'span' | 'bracket' | 'brace' | 'leader';
  end?: Point;
  arrow?: 'none' | 'start' | 'end' | 'both';
  lineColor?: string;
  lineWidth?: number;
  lineDash?: string;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string | number;
  fontStyle?: string;
  textColor?: string;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  background?: string;
  backgroundOpacity?: number;
  border?: string;
  borderWidth?: number;
  callout?: { x: number; y: number };
}

export interface DrawingAssetJson extends DrawingGeometryJson {
  source: string;
  mimeType?: string;
  preserveAspectRatio?: boolean;
  opacity?: number;
  alt?: string;
}

export interface DrawingSharedBusJson extends DrawingGeometryJson {
  orientation?: 'horizontal' | 'vertical';
  stroke?: string;
  strokeWidth?: number;
  label?: string;
  widthLabel?: string;
  arrow?: 'none' | 'start' | 'end' | 'both';
  taps?: Array<{ id: string; position: number; length?: number; direction?: 'in' | 'out' | 'both' }>;
}

export interface DrawingShapeJson extends DrawingGeometryJson {
  shape: 'rectangle' | 'rounded-rectangle' | 'ellipse' | 'triangle' | 'trapezoid' | 'chevron' | 'block-arrow' | 'double-arrow';
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  dash?: string;
  radius?: number;
  text?: string;
  textColor?: string;
  fontSize?: number;
  fontWeight?: string | number;
  rotation?: number;
}

export interface DrawingStructuredCellJson {
  row: number;
  column: number;
  rowSpan?: number;
  columnSpan?: number;
  text?: string;
  fill?: string;
  textColor?: string;
  fontSize?: number;
  fontWeight?: string | number;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
}

export interface DrawingStructuredBlockJson extends DrawingGeometryJson {
  rows: number;
  columns: number;
  title?: string;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  padding?: number;
  rowHeights?: number[];
  columnWidths?: number[];
  cells: DrawingStructuredCellJson[];
}

export interface DrawingGroupJson extends DrawingGeometryJson {
  name?: string;
  memberIds: string[];
  parentId?: string;
  locked?: boolean;
}

export interface DrawingStackJson {
  id: string;
  ownerId: string;
  count: number;
  offsetX?: number;
  offsetY?: number;
  label?: string;
  visibleBackCopies?: number;
  layerId?: string;
  visible?: boolean;
}

export interface DrawingPortPlacementJson {
  id: string;
  portRef: string;
  layerId?: string;
  anchor: Point;
  label?: Point;
}

export interface DrawingRouteNodeJson {
  id: string;
  kind: 'endpoint' | 'bend' | 'junction';
  x: number;
  y: number;
  endpointRef?: string;
}

export interface DrawingNetRouteJson {
  id: string;
  netId: string;
  layerId?: string;
  nodes: DrawingRouteNodeJson[];
  segments: { id: string; from: string; to: string }[];
}

export interface DrawingNetLabelJson {
  id: string;
  netId: string;
  text?: string;
  visible?: boolean;
  anchor?: Point;
  offset?: Point;
  layerId?: string;
}

export interface GuideJson {
  id: string;
  orientation: 'horizontal' | 'vertical';
  position: number;
}

type Severity = 'error' | 'warning' | 'info';

export interface InputProfileJson {
  name?: string;
  /** `"Shift+z": "view.zoomIn"` のようなコマンド割当。 */
  keyboard?: Record<string, string>;
  mouse?: Record<string, string>;
  [k: string]: unknown;
}

// ---------------------------------------------------------------- user-overrides.json

export interface UserOverridesJson {
  format?: string;
  version?: string;
  circuit?: Partial<CircuitJson>;
  drawing?: Partial<DrawingJson>;
  [k: string]: unknown;
}

// ---------------------------------------------------------------- project.json

export interface ProjectJson {
  format?: string;
  version?: string;
  /** v1 形式。v2 (circuits/stylesheets) のときは無い。 */
  circuit?: string;
  drawing?: {
    defaults?: string;
    overrides?: string[];
    [k: string]: unknown;
  };
  /** v2 形式 (指示B): circuit.json を複数ファイルへ分割できる。moduleName でマージする。 */
  circuits?: string[];
  /** v2 形式: Schematic Style Sheet (diagram.css 等)。読込順に cascade する。 */
  stylesheets?: string[];
  /** v2 形式: GUI で確定した位置・サイズ・配線経路。 */
  layout?: string;
  workspaceState?: string;
  topModule?: string;
  [k: string]: unknown;
}
