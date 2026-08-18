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
  /** 図の起点 Module。ドリルダウン中は topModule と異なる。 */
  rootModule: string;
  onDrillDown: (moduleName: string) => void;
  /** 階層ドリルダウンの Back/Forward (仕様書 §5.1 階層GUI拡張)。 */
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  /** 構造上の親モジュールへ移動。top module のときは無操作。 */
  onParent: () => void;
  /** Focus (subtree filter) の状態。undefined のとき全体表示。 */
  focusRoot: string | undefined;
  /** Focus の設定/解除。 */
  onSetFocus: (moduleName: string | undefined) => void;
  presentationOverrides: Record<string, string>;
  onPresentationChange: (symbolId: string, mode: ModulePresentationMode) => void;
  selection?: ReadonlySet<string>;
  onSelect?: (id: string, additive: boolean) => void;
}

export function HierarchyPanel(props: HierarchyPanelProps) {
  const { model, rootModule, focusRoot } = props;
  const root = model.modules.get(rootModule);

  // Focus が設定されているときは focusRoot のモジュールから開始
  const displayRoot = focusRoot ? model.modules.get(focusRoot) : root;
  const displayRootName = focusRoot ?? rootModule;

  // Current-hierarchy row への ref (auto-scroll 用)
  const currentHierarchyRef = useRef<HTMLDivElement | null>(null);

  // 現在の hierarchy 行が変わったときに自動スクロール
  useEffect(() => {
    if (currentHierarchyRef.current) {
      currentHierarchyRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [rootModule]); // focusRoot は変わっても current hierarchy 行自体は変わらないので rootModule のみ

  // Focus 対象: 選択中の instance id を Module 名へ解決する (selection は instance id の集合であり、
  // Module 名そのものではない — Focus は Module 名を必要とするため、必ずここで解決する)
  const resolveModuleNameFromInstanceId = (instanceId: string): string | undefined => {
    for (const m of model.modules.values()) {
      for (const symbol of m.symbols) {
        if (symbol.id === instanceId && symbol.moduleName) {
          return symbol.moduleName;
        }
      }
    }
    return undefined;
  };
  const selectedIds = props.selection ? Array.from(props.selection) : [];
  const firstSelectedModule =
    selectedIds.length > 0 ? resolveModuleNameFromInstanceId(selectedIds[0]!) : undefined;

  // Breadcrumb: focus root の path を計算
  const focusBreadcrumbPath: string[] = [];
  if (focusRoot && focusRoot !== model.topModule) {
    // Focus root から top module まで遡る
    const buildPath = (moduleName: string): string[] => {
      if (moduleName === model.topModule) return [model.topModule];
      // moduleName を child として持つ親を探す
      for (const [parentName, parentModule] of model.modules) {
        if (parentName === moduleName) continue;
        for (const symbol of parentModule.symbols) {
          if (symbol.moduleName === moduleName) {
            return [...buildPath(parentName), moduleName];
          }
        }
      }
      return [moduleName];
    };
    focusBreadcrumbPath.push(...buildPath(focusRoot));
  }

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
              if (firstSelectedModule && firstSelectedModule !== rootModule) {
                props.onSetFocus(firstSelectedModule);
              }
            }}
            disabled={!firstSelectedModule || firstSelectedModule === rootModule}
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
            Focus: {focusBreadcrumbPath.length > 0 ? focusBreadcrumbPath.join(' > ') : focusRoot}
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

      {!displayRoot && <p className="app__note">Module "{displayRootName}" が解決できない。</p>}
      {displayRoot && (
        <ModuleNode
          module={displayRoot}
          depth={0}
          seen={new Set()}
          currentHierarchyRef={currentHierarchyRef}
          isCurrent={displayRootName === rootModule}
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
  isCurrent,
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
  /** Whether this node represents the current hierarchy root */
  isCurrent: boolean;
}) {
  const nextSeen = new Set(seen).add(module.name);
  const selected = instanceId !== undefined && (props.selection?.has(instanceId) ?? false);
  const isCurrentRow = isCurrent && !instanceName; // Only top-level, not instances

  const headerProps = instanceId
    ? {
        // Instance: Single Click = 選択、Double Click = 階層へ入る (指示Aフェーズ6)
        onClick: (e: React.MouseEvent) => props.onSelect?.(instanceId, e.shiftKey || e.ctrlKey),
        onDoubleClick: () => props.onDrillDown(module.name),
        title: `${instanceName} : ${module.name} (ダブルクリックで階層へ入る)`,
      }
    : {
        // 最上位 (Instance ではない) はこれまでどおり Single Click で起点にする
        onClick: () => props.onDrillDown(module.name),
        title: `${module.name} を図の起点にする`,
      };

  let labelClasses = `tree__label${selected ? ' is-selected' : ''}`;
  if (isCurrentRow) {
    labelClasses += ' is-current-hierarchy';
  }

  return (
    <div
      className="tree__node"
      style={{ marginLeft: depth === 0 ? 0 : 14 }}
      ref={isCurrentRow ? currentHierarchyRef : null}
    >
      <div className={labelClasses}>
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
          isCurrent={false}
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
  isCurrent,
  ...props
}: HierarchyPanelProps & {
  symbol: SymbolModel;
  depth: number;
  seen: ReadonlySet<string>;
  currentHierarchyRef: React.MutableRefObject<HTMLDivElement | null>;
  isCurrent: boolean;
}) {
  const child = symbol.moduleName ? props.model.modules.get(symbol.moduleName) : undefined;
  const mode = (props.presentationOverrides[symbol.id] ??
    symbol.presentation.mode ??
    'collapsed') as ModulePresentationMode;

  const expandable = child !== undefined && !symbol.placeholder && !seen.has(child.name);
  const showChildren = expandable && (mode === 'expanded' || mode === 'inline' || mode === 'expanded-depth');
  const selected = props.selection?.has(symbol.id) ?? false;

  // Instance が current hierarchy になることはない (current hierarchy は Module で、Instance ではない)
  const isCurrentRow = false;

  let labelClasses = `tree__label${selected ? ' is-selected' : ''}`;
  if (isCurrentRow) {
    labelClasses += ' is-current-hierarchy';
  }

  return (
    <div className="tree__node" style={{ marginLeft: 14 }}>
      <div className={labelClasses} ref={isCurrentRow ? currentHierarchyRef : null}>
        <span className="tree__icon tree__icon--instance" title={expandable ? 'Module Instance' : 'Symbol'}>
          {expandable ? '▭' : '▪'}
        </span>
        <button
          type="button"
          className="tree__instance tree__instance--link"
          onClick={(e) => props.onSelect?.(symbol.id, e.shiftKey || e.ctrlKey)}
          onDoubleClick={expandable ? () => props.onDrillDown(child!.name) : undefined}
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
          isCurrent={child.name === props.rootModule}
          {...props}
        />
      )}
    </div>
  );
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
