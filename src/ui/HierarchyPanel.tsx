/**
 * 階層パネル (仕様書 §5.1, §5.2)。
 *
 * ツリーの各 Module Instance に対して:
 *   - 表示モード (collapsed / expanded / expanded-depth / inline / blackbox) を切り替える
 *   - その Module を図の起点にする (ドリルダウン)
 *
 * 表示モードの変更は GUI 一時状態として扱い、`presentationOverrides` へ入れる。
 * 恒久化したい場合は override レイヤへ書き出す (M7 の保存経路)。
 *
 * 階層ナビゲーション (Back/Forward/Parent) と Focus (subtree filter) はこのパネルで管理される。
 * どちらも pure view-state で、documentStore や undo history には影響しない。
 */

import { useEffect, useRef } from 'react';

import type {
  ModuleModel,
  SemanticModel,
  SymbolModel,
} from '../core/model/semantic';
import type { ModulePresentationMode } from '../core/model/types';

const MODES: { value: ModulePresentationMode; label: string }[] = [
  { value: 'collapsed', label: '畳む' },
  { value: 'expanded', label: '展開' },
  { value: 'expanded-depth', label: '深さ指定' },
  { value: 'inline', label: 'インライン' },
  { value: 'blackbox', label: 'ブラックボックス' },
];

export interface HierarchyPanelProps {
  model: SemanticModel;
  /**
   * 図の起点を示すInstance path。
   * - undefined: topModuleが起点
   * - "soc_top": top内のu_coreインスタンスの先のcoreモジュール
   * - "soc_top/u_core/u_dma": さらに下の層へ
   */
  rootModule: string;
  /** instance path形式で呼び出し。 */
  onDrillDown: (instancePath: string) => void;
  /** 階層ドリルダウンの Back/Forward (仕様書 §5.1 階層GUI拡張)。 */
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  /** 構造上の親モジュールへ移動。top module のときは無操作。 */
  onParent: () => void;
  /** Focus (subtree filter) の状態。instance path形式。undefined のとき全体表示。 */
  focusRoot: string | undefined;
  /** Focus の設定/解除。instance path形式で受け取る。 */
  onSetFocus: (instancePath: string | undefined) => void;
  presentationOverrides: Record<string, string>;
  onPresentationChange: (symbolId: string, mode: ModulePresentationMode) => void;
  selection?: ReadonlySet<string>;
  onSelect?: (id: string, additive: boolean) => void;
  hierarchyDrag?: {
    ids: readonly string[];
    targetModuleName?: string;
    valid?: boolean;
    message?: string;
  };
  onHierarchyDragStart?: (ids: readonly string[]) => void;
  onHierarchyDragTarget?: (ids: readonly string[], targetModuleName: string, label: string) => void;
  onHierarchyDrop?: (ids: readonly string[], targetModuleName: string) => void;
  onHierarchyDragEnd?: () => void;
}

export function HierarchyPanel(props: HierarchyPanelProps) {
  const { model, rootModule, focusRoot } = props;

  /**
   * Instance pathをモジュール定義に解決する。
   * "soc_top/u_core/u_dma" → その最後のモジュール定義を返す
   */
  const resolveModuleFromInstancePath = (path: string): ModuleModel | undefined => {
    if (!path || path === model.topModule) return model.modules.get(model.topModule);

    const segments = path.split('/');
    let currentModuleName = model.topModule;

    for (let i = 1; i < segments.length; i++) {
      const instanceName = segments[i]!;
      const module = model.modules.get(currentModuleName);
      if (!module) break;

      // symbolsByInstanceName があるなら使う (効率的)
      const symbol = module.symbolsByInstanceName?.get(instanceName) ??
        module.symbols.find((s) => s.instanceName === instanceName);

      if (!symbol?.moduleName) break;
      currentModuleName = symbol.moduleName;
    }
    return model.modules.get(currentModuleName);
  };

  const root = resolveModuleFromInstancePath(rootModule);

  // Focus が設定されているときは focusRoot のモジュールから開始
  const displayRoot = focusRoot ? resolveModuleFromInstancePath(focusRoot) : root;
  const displayRootPath = focusRoot ?? rootModule;

  // Current-hierarchy row への ref (auto-scroll 用)
  const currentHierarchyRef = useRef<HTMLDivElement | null>(null);

  // 現在の hierarchy 行が変わったときに自動スクロール
  useEffect(() => {
    if (currentHierarchyRef.current) {
      currentHierarchyRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [rootModule]); // focusRoot は変わっても current hierarchy 行自体は変わらないので rootModule のみ

  /**
   * Focus 対象: 選択中の instance id から Instance path を構築する。
   * 現在の rootModule を起点に、そのモジュール定義配下を DFS して instanceId を探し、
   * 実際に辿った instance name の連なりとして絶対 path (top からの path) を組み立てる。
   * bare moduleName を返すと `resolveModuleFromInstancePath` がそれを path として
   * 誤解釈し (スラッシュが無いので即 topModule に解決してしまう)、Focus が全体表示に
   * 化けてしまうため、必ず正しい path を組み立てて返すこと。
   */
  const resolveInstancePathFromInstanceId = (instanceId: string): string | undefined => {
    const rootDef = resolveModuleFromInstancePath(rootModule);
    if (!rootDef) return undefined;
    const search = (mod: ModuleModel, path: string, seen: ReadonlySet<string>): string | undefined => {
      if (seen.has(mod.name)) return undefined;
      const nextSeen = new Set(seen).add(mod.name);
      for (const symbol of mod.symbols) {
        if (symbol.id === instanceId) return `${path}/${symbol.instanceName}`;
        if (symbol.moduleName) {
          const child = model.modules.get(symbol.moduleName);
          if (child) {
            const found = search(child, `${path}/${symbol.instanceName}`, nextSeen);
            if (found) return found;
          }
        }
      }
      return undefined;
    };
    return search(rootDef, rootModule, new Set());
  };
  const selectedIds = props.selection ? Array.from(props.selection) : [];
  const firstSelectedInstancePath =
    selectedIds.length > 0 ? resolveInstancePathFromInstanceId(selectedIds[0]!) : undefined;

  return (
    <section className="panel">
      <div className="hierarchy-panel__header">
        <h2 className="panel__title">
          階層
        </h2>
        <div className="hierarchy-panel__nav-buttons">
          <button
            type="button"
            onClick={props.onGoBack}
            disabled={!props.canGoBack}
            title="1つ前の階層へ戻る"
            className="hierarchy-panel__nav-btn"
          >
            ←
          </button>
          <button
            type="button"
            onClick={props.onGoForward}
            disabled={!props.canGoForward}
            title="Back で戻る前の階層へ進む"
            className="hierarchy-panel__nav-btn"
          >
            →
          </button>
          <button
            type="button"
            onClick={props.onParent}
            disabled={rootModule === model.topModule}
            title="構造上の親モジュールへ移動"
            className="hierarchy-panel__nav-btn"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => {
              if (firstSelectedInstancePath && firstSelectedInstancePath !== rootModule) {
                props.onSetFocus(firstSelectedInstancePath);
              }
            }}
            disabled={!firstSelectedInstancePath || firstSelectedInstancePath === rootModule}
            title="選択モジュールの subtree に絞る"
            className="hierarchy-panel__nav-btn"
          >
            ◎
          </button>
        </div>
      </div>

      {/* Focus 中の表示 */}
      {focusRoot && (
        <div className="hierarchy-panel__focus-header">
          <span className="hierarchy-panel__focus-label">
            Focus: {focusRoot}
          </span>
          <button
            type="button"
            onClick={() => props.onSetFocus(undefined)}
            title="全体表示に戻す"
            className="hierarchy-panel__focus-clear"
          >
            ✕
          </button>
        </div>
      )}

      {/* Current hierarchy indicator when focus hides it */}
      {focusRoot && focusRoot !== rootModule && (
        <div className="hierarchy-panel__current-indicator">
          <span className="hierarchy-panel__current-label">
            Current: {rootModule}
          </span>
        </div>
      )}

      {/* Legacy: rootModule が top と異なるときの "↑ topModule" リンク
           (今は header の ↑ ボタンで実現されるが、互換性のため残す)
           実際にはこのリンクは今は不要だが、requirements に明記されてないので慎重に削除しない
      */}
      {rootModule !== model.topModule && !focusRoot && (
        <button
          type="button"
          className="panel__link"
          onClick={() => props.onDrillDown(model.topModule)}
          title="最上位へ戻る"
        >
          ↑ {model.topModule}
        </button>
      )}

      {!displayRoot && <p className="app__note">Module "{displayRootPath}" が解決できない。</p>}
      {displayRoot && (
        <ModuleNode
          module={displayRoot}
          depth={0}
          seen={new Set()}
          currentHierarchyRef={currentHierarchyRef}
          instancePath={displayRootPath}
          currentHierarchyPath={rootModule}
          {...props}
        />
      )}
    </section>
  );
}

function ModuleNode({
  module,
  depth,
  seen,
  instanceName,
  instanceId,
  currentHierarchyRef,
  instancePath,
  currentHierarchyPath,
  ...props
}: HierarchyPanelProps & {
  module: ModuleModel;
  depth: number;
  seen: ReadonlySet<string>;
  instanceName?: string;
  /** Instance の場合の選択対象 id。ドリルダウン用の Single/Double Click 分離に使う。 */
  instanceId?: string;
  /** Ref to attach to current-hierarchy row for auto-scroll */
  currentHierarchyRef: React.MutableRefObject<HTMLDivElement | null>;
  /** This node's instance path (e.g., "soc_top/u_core") */
  instancePath: string;
  /** Current hierarchy path passed down for comparison */
  currentHierarchyPath: string;
}) {
  const nextSeen = new Set(seen).add(module.name);
  const selected = instanceId !== undefined && (props.selection?.has(instanceId) ?? false);
  // current hierarchy は instance path で比較する
  const isCurrentRow = instancePath === currentHierarchyPath;

  const headerProps = instanceId
    ? {
        // Instance: Single Click = 選択、Double Click = 階層へ入る (指示Aフェーズ6)
        onClick: (e: React.MouseEvent) => props.onSelect?.(instanceId, e.shiftKey || e.ctrlKey),
        onDoubleClick: () => props.onDrillDown(instancePath),
        title: `${instanceName} : ${module.name} (ダブルクリックで階層へ入る)`,
      }
    : {
        // 最上位 (Instance ではない) はこれまでどおり Single Click で起点にする
        onClick: () => props.onDrillDown(instancePath),
        title: `${module.name} を図の起点にする`,
      };

  let labelClasses = `tree__label${selected ? ' is-selected' : ''}`;
  if (isCurrentRow) {
    labelClasses += ' is-current-hierarchy';
  }
  const isDropTarget = props.hierarchyDrag?.targetModuleName === module.name;
  if (isDropTarget) labelClasses += props.hierarchyDrag?.valid ? ' is-drop-target-valid' : ' is-drop-target-invalid';

  const dragIds = instanceId && props.selection?.has(instanceId)
    ? [...props.selection]
    : instanceId
      ? [instanceId]
      : [];

  return (
    <div
      className="tree__node"
      style={{ marginLeft: depth === 0 ? 0 : 14 }}
      ref={isCurrentRow ? currentHierarchyRef : null}
    >
      <div
        className={labelClasses}
        data-module-drop-target={module.name}
        data-module-drop-label={instanceName ? `${instanceName} : ${module.name}` : module.name}
        draggable={instanceId !== undefined}
        onDragStart={instanceId ? (event) => startHierarchyDrag(event, dragIds, props) : undefined}
        onDragEnd={instanceId ? props.onHierarchyDragEnd : undefined}
        onDragOver={(event) => {
          const ids = props.hierarchyDrag?.ids;
          if (!ids || ids.length === 0) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = props.hierarchyDrag?.valid === false ? 'none' : 'move';
          props.onHierarchyDragTarget?.(ids, module.name, instanceName ? `${instanceName} : ${module.name}` : module.name);
        }}
        onDrop={(event) => {
          const ids = props.hierarchyDrag?.ids;
          if (!ids || ids.length === 0) return;
          event.preventDefault();
          if (props.hierarchyDrag?.valid) props.onHierarchyDrop?.(ids, module.name);
          props.onHierarchyDragEnd?.();
        }}
        title={isDropTarget ? props.hierarchyDrag?.message : undefined}
      >
        <span className="tree__icon tree__icon--module" title="Module">
          ▭
        </span>
        <button type="button" className="tree__module tree__module--link" {...headerProps}>
          {instanceName ? `${instanceName} : ${module.displayName ?? module.name}` : module.displayName ?? module.name}
        </button>
        <span className="tree__meta">
          {module.ports.length}p · {module.symbols.length}s · {module.nets.length}n
        </span>
        {module.inCycle && <span className="tag tag--error">循環</span>}
      </div>

      {module.symbols.map((s) => (
        <SymbolNode
          key={s.id}
          symbol={s}
          depth={depth + 1}
          seen={nextSeen}
          currentHierarchyRef={currentHierarchyRef}
          parentInstancePath={instancePath}
          currentHierarchyPath={currentHierarchyPath}
          {...props}
        />
      ))}
    </div>
  );
}

function SymbolNode({
  symbol,
  depth,
  seen,
  currentHierarchyRef,
  parentInstancePath,
  currentHierarchyPath,
  ...props
}: HierarchyPanelProps & {
  symbol: SymbolModel;
  depth: number;
  seen: ReadonlySet<string>;
  currentHierarchyRef: React.MutableRefObject<HTMLDivElement | null>;
  /** Parent node's instance path */
  parentInstancePath: string;
  /** Current hierarchy path passed down for comparison */
  currentHierarchyPath: string;
}) {
  const child = symbol.moduleName ? props.model.modules.get(symbol.moduleName) : undefined;
  const mode = (props.presentationOverrides[symbol.id] ??
    symbol.presentation.mode ??
    'collapsed') as ModulePresentationMode;

  const expandable = child !== undefined && !symbol.placeholder && !seen.has(child.name);
  const showChildren = expandable && (mode === 'expanded' || mode === 'inline' || mode === 'expanded-depth');
  const selected = props.selection?.has(symbol.id) ?? false;
  const dragIds = selected && props.selection ? [...props.selection] : [symbol.id];
  const isDropTarget = child !== undefined && props.hierarchyDrag?.targetModuleName === child.name;
  const symbolRowClasses = [
    'tree__label',
    isDropTarget ? (props.hierarchyDrag?.valid ? 'is-drop-target-valid' : 'is-drop-target-invalid') : '',
  ].filter(Boolean).join(' ');

  // この symbol instance のパス
  const childInstancePath = `${parentInstancePath}/${symbol.instanceName}`;

  return (
    <div className="tree__node" style={{ marginLeft: 14 }}>
      <div
        className={symbolRowClasses}
        draggable
        onDragStart={(event) => startHierarchyDrag(event, dragIds, props)}
        onDragEnd={props.onHierarchyDragEnd}
        data-module-drop-target={child?.name}
        data-module-drop-label={child ? `${symbol.instanceName} : ${child.name}` : undefined}
        onDragOver={child ? (event) => {
          const ids = props.hierarchyDrag?.ids;
          if (!ids || ids.length === 0) return;
          event.preventDefault();
          props.onHierarchyDragTarget?.(ids, child.name, `${symbol.instanceName} : ${child.name}`);
        } : undefined}
        onDrop={child ? (event) => {
          const ids = props.hierarchyDrag?.ids;
          if (!ids || ids.length === 0) return;
          event.preventDefault();
          if (props.hierarchyDrag?.valid) props.onHierarchyDrop?.(ids, child.name);
          props.onHierarchyDragEnd?.();
        } : undefined}
        title={isDropTarget ? props.hierarchyDrag?.message : undefined}
      >
        <span className="tree__icon tree__icon--instance" title={expandable ? 'Module Instance' : 'Symbol'}>
          {expandable ? '▭' : '▪'}
        </span>
        <button
          type="button"
          className={`tree__instance tree__instance--link${selected ? ' is-selected' : ''}`}
          onClick={(e) => props.onSelect?.(symbol.id, e.shiftKey || e.ctrlKey)}
          onDoubleClick={expandable ? () => props.onDrillDown(childInstancePath) : undefined}
          title={expandable ? `${symbol.instanceName} : ${child!.name} (ダブルクリックで階層へ入る)` : symbol.instanceName}
        >
          {expandable && child ? `${symbol.instanceName} : ${child.name}` : symbol.instanceName}
        </button>
        <span className="tree__type">
          {symbol.type}
          {symbol.variant ? `/${symbol.variant}` : ''}
        </span>

        {expandable && (
          <select
            className="tree__mode"
            value={mode}
            onChange={(e) =>
              props.onPresentationChange(symbol.id, e.target.value as ModulePresentationMode)
            }
            title="表示モード"
          >
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        )}

        {symbol.placeholder && (
          <span className="tag tag--error">{placeholderLabel(symbol.placeholder.kind)}</span>
        )}
        {symbol.portsUnknown && !symbol.placeholder && (
          <span className="tag tag--info">Port 未確定</span>
        )}
        {!symbol.enabled && <span className="tag">無効</span>}
      </div>

      {showChildren && child && (
        <ModuleNode
          module={child}
          depth={depth}
          seen={seen}
          instanceName={symbol.instanceName}
          instanceId={symbol.id}
          currentHierarchyRef={currentHierarchyRef}
          instancePath={childInstancePath}
          currentHierarchyPath={currentHierarchyPath}
          {...props}
        />
      )}
    </div>
  );
}

function startHierarchyDrag(
  event: React.DragEvent,
  ids: readonly string[],
  props: Pick<HierarchyPanelProps, 'onHierarchyDragStart'>,
): void {
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-cad-symbol-ids', JSON.stringify(ids));
  event.dataTransfer.setData('text/plain', ids.join(','));
  props.onHierarchyDragStart?.(ids);
}

function placeholderLabel(kind: string): string {
  switch (kind) {
    case 'cyclic-hierarchy':
      return '循環参照';
    case 'missing-module':
      return 'Module 未定義';
    default:
      return '未知の Symbol';
  }
}
