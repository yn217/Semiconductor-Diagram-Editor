/**
 * 選択中の Entity を表示・編集するパネル (指示A フェーズ4)。
 *
 * 選択の種類 (Module / Symbol / 複数選択) に応じてタブ内容を切り替える。
 * 新規状態は持たず、既存 store (selection/flat/presentationOverrides) と
 * `documentStore.edit` だけで完結させる。編集は必ず override レイヤ経由
 * (`interaction/symbolEdits.ts`) — 解決済みモデルを直接書き換えない。
 */

import { useMemo } from 'react';
import type { LayoutNode } from '../core/layout/types';
import type { CircuitJson, Direction, ModulePresentationMode, PortJson, Rect, Side, UserOverridesJson } from '../core/model/types';
import { sizeConstraint, upsertConstraint } from '../interaction/symbolEdits';
import { isResizableSymbolType } from '../core/symbols/capability';
import { FILL_CATEGORY } from '../core/style/compile';
import { useDocumentStore } from '../state/documentStore';
import { addModulePortMutator, defaultModulePort, modulePortReferences, removeModulePortMutator, reorderModulePortMutator, updateModulePortMutator } from '../interaction/modulePortEdits';

export interface InspectorProps {
  selection: ReadonlySet<string>;
  flat: readonly LayoutNode[];
  presentationOverrides: Record<string, string>;
  onPresentationChange: (symbolId: string, mode: ModulePresentationMode) => void;
  edit: (label: string, mutate: (current: UserOverridesJson) => UserOverridesJson, mergeKey?: string) => void;
  onJumpToJson: (node: LayoutNode) => void;
  /**
   * v2 project かどうか。v2 では Size 編集も Canvas drag/resize と同じ
   * `onResizeSymbol` (→ `updateLayoutAt` → layout.json) を通す必要があり、
   * ここで独自に `edit()`/`sizeConstraint` を呼んではいけない (Phase 11 §11.2 —
   * Inspector が Canvas と別の Layout 書き込み経路を持っていた実バグ)。
   */
  isV2: boolean;
  /** v2: Canvas drag/resize と共通の resize 経路 (App.tsx の onResizeSymbol)。 */
  onResizeSymbol: (id: string, rect: Rect) => void;
  circuit: CircuitJson | undefined;
  editCircuitAt: (label: string, mutate: (current: CircuitJson) => CircuitJson) => void;
  onRotateSymbol: (id: string, delta: 90 | -90) => void;
}

const PRESENTATION_MODES: ModulePresentationMode[] = [
  'collapsed',
  'expanded',
  'expanded-depth',
  'inline',
  'blackbox',
];

export function Inspector({
  selection,
  flat,
  presentationOverrides,
  onPresentationChange,
  edit,
  onJumpToJson,
  isV2,
  onResizeSymbol,
  circuit,
  editCircuitAt,
  onRotateSymbol,
}: InspectorProps) {
  const selectedNodes = useMemo(
    () => flat.filter((n) => selection.has(n.id)),
    [flat, selection],
  );

  return (
    <section className="panel panel--inspector">
      <h2 className="panel__title">Inspector</h2>
      {selectedNodes.length === 0 ? (
        <div className="inspector__body">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--muted)' }}>
            選択されていません
          </div>
        </div>
      ) : selectedNodes.length > 1 ? (
        <MultiSelectTab nodes={selectedNodes} />
      ) : selectedNodes[0]!.kind === 'module-expanded' || selectedNodes[0]!.kind === 'module-collapsed' ? (
        <ModuleTab
          node={selectedNodes[0]!}
          presentationOverrides={presentationOverrides}
          onPresentationChange={onPresentationChange}
          onJumpToJson={onJumpToJson}
          circuit={circuit}
          editCircuitAt={editCircuitAt}
        />
      ) : (
        <SymbolTab
          node={selectedNodes[0]!}
          edit={edit}
          onJumpToJson={onJumpToJson}
          isV2={isV2}
          onResizeSymbol={onResizeSymbol}
          onRotateSymbol={onRotateSymbol}
          editCircuitAt={editCircuitAt}
        />
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="inspector__field">
      <span className="inspector__field-label">{label}</span>
      <span className="inspector__field-value">{children}</span>
    </div>
  );
}

function ModuleTab({
  node,
  presentationOverrides,
  onPresentationChange,
  onJumpToJson,
  circuit,
  editCircuitAt,
}: {
  node: LayoutNode;
  presentationOverrides: Record<string, string>;
  onPresentationChange: (symbolId: string, mode: ModulePresentationMode) => void;
  onJumpToJson: (node: LayoutNode) => void;
  circuit: CircuitJson | undefined;
  editCircuitAt: InspectorProps['editCircuitAt'];
}) {
  const mode = (presentationOverrides[node.id] as ModulePresentationMode | undefined) ?? 'expanded';
  return (
    <div className="inspector__body">
      <Field label="種別">Module</Field>
      <Field label="moduleName">{node.moduleName ?? '—'}</Field>
      <Field label="instanceName">{node.instanceName}</Field>
      <Field label="id">{node.id}</Field>
      <Field label="Position/Size">
        {`x=${round(node.rect.x)}, y=${round(node.rect.y)}, w=${round(node.rect.w)}, h=${round(node.rect.h)}`}
      </Field>
      <Field label="表示モード">
        <select value={mode} onChange={(e) => onPresentationChange(node.id, e.target.value as ModulePresentationMode)}>
          {PRESENTATION_MODES.map((m) => (
            <option key={m} value={m}>
              {presentationLabel(m)}
            </option>
          ))}
        </select>
      </Field>
      <ModulePortEditor moduleName={node.moduleName ?? node.instanceName} circuit={circuit} editCircuitAt={editCircuitAt} />
      <button type="button" onClick={() => onJumpToJson(node)}>
        JSONへ
      </button>
    </div>
  );
}

function ModulePortEditor({ moduleName, circuit, editCircuitAt }: { moduleName: string; circuit: CircuitJson | undefined; editCircuitAt: InspectorProps['editCircuitAt'] }) {
  const definition = circuit?.moduleDefinitions.find((item) => item.moduleName === moduleName);
  if (!definition) return <Field label="Port">定義なし</Field>;
  const add = (direction: Direction) => {
    let index = 1;
    while (definition.ports.some((port) => port.name === `${direction === 'input' ? 'IN' : direction === 'output' ? 'OUT' : 'IO'}${index}`)) index++;
    const port = defaultModulePort(direction, `${direction === 'input' ? 'IN' : direction === 'output' ? 'OUT' : 'IO'}${index}`);
    editCircuitAt(`Port追加: ${moduleName}.${port.name}`, addModulePortMutator(moduleName, port));
  };
  const update = (port: PortJson, patch: Partial<PortJson>) => editCircuitAt(`Port編集: ${moduleName}.${port.name}`, updateModulePortMutator(moduleName, port.name, patch));
  const remove = (port: PortJson) => {
    const refs = circuit ? modulePortReferences(circuit, moduleName, port.name) : [];
    if (refs.length > 0) return;
    editCircuitAt(`Port削除: ${moduleName}.${port.name}`, removeModulePortMutator(moduleName, port.name));
  };
  return <div className="inspector__module-ports">
    <div className="inspector__module-ports-header"><span>Ports ({definition.ports.length})</span><span>
      <button type="button" onClick={() => add('input')}>+ In</button>
      <button type="button" onClick={() => add('output')}>+ Out</button>
      <button type="button" onClick={() => add('inout')}>+ IO</button>
    </span></div>
    {definition.ports.map((port) => {
      const connected = (circuit ? modulePortReferences(circuit, moduleName, port.name) : []).length > 0;
      return <div className="inspector__module-port" key={port.name}>
        <input aria-label={`${port.name} name`} defaultValue={port.name} disabled={connected} onBlur={(event) => {
          const name = event.target.value.trim();
          if (name && name !== port.name && !definition.ports.some((candidate) => candidate.name === name)) update(port, { name });
        }} />
        <select aria-label={`${port.name} direction`} value={port.direction} onChange={(event) => update(port, { direction: event.target.value as Direction })}>
          <option value="input">In</option><option value="output">Out</option><option value="inout">IO</option>
        </select>
        <input aria-label={`${port.name} width`} type="number" min="1" value={typeof port.width === 'number' ? port.width : 1} onChange={(event) => update(port, { width: Math.max(1, Number(event.target.value) || 1) })} />
        <select aria-label={`${port.name} side`} value={port.side ?? (port.direction === 'output' ? 'right' : 'left')} onChange={(event) => update(port, { side: event.target.value as Side })}>
          <option value="left">L</option><option value="right">R</option><option value="top">T</option><option value="bottom">B</option>
        </select>
        <button type="button" title="上へ" onClick={() => editCircuitAt(`Port順序変更: ${moduleName}.${port.name}`, reorderModulePortMutator(moduleName, port.name, 'up'))}>↑</button>
        <button type="button" title="下へ" onClick={() => editCircuitAt(`Port順序変更: ${moduleName}.${port.name}`, reorderModulePortMutator(moduleName, port.name, 'down'))}>↓</button>
        <button type="button" title={connected ? '接続中のPortは削除できません' : '削除'} disabled={connected} onClick={() => remove(port)}>×</button>
      </div>;
    })}
  </div>;
}

function ConstantFields({ node, editCircuitAt }: { node: LayoutNode; editCircuitAt: InspectorProps['editCircuitAt'] }) {
  const properties = node.symbol.properties;
  const update = (patch: Record<string, unknown>) => editCircuitAt(`定数編集: ${node.instanceName}`, (current) => ({
    ...current,
    moduleDefinitions: current.moduleDefinitions.map((module) => ({
      ...module,
      symbols: module.symbols.map((symbol) => symbol.id === node.id ? { ...symbol, properties: { ...(symbol.properties ?? {}), ...patch } } : symbol),
    })),
  }));
  return <>
    <Field label="Constant Value"><input className="inspector__number" type="text" defaultValue={String(properties['value'] ?? 0)} onBlur={(event) => update({ value: event.target.value })} /></Field>
    <Field label="Width"><input className="inspector__number" type="number" min="1" defaultValue={Number(properties['width'] ?? 1)} onBlur={(event) => update({ width: Math.max(1, Number(event.target.value) || 1) })} /></Field>
    <Field label="Radix"><select defaultValue={String(properties['radix'] ?? 'dec')} onChange={(event) => update({ radix: event.target.value })}><option value="dec">Decimal</option><option value="hex">Hex</option><option value="bin">Binary</option></select></Field>
  </>;
}

function RegionFields({ node, editCircuitAt }: { node: LayoutNode; editCircuitAt: InspectorProps['editCircuitAt'] }) {
  const properties = node.symbol.properties;
  const update = (patch: Record<string, unknown>) => editCircuitAt(`Region編集: ${node.instanceName}`, (current) => ({
    ...current,
    moduleDefinitions: current.moduleDefinitions.map((module) => ({
      ...module,
      symbols: module.symbols.map((symbol) => symbol.id === node.id ? { ...symbol, properties: { ...(symbol.properties ?? {}), ...patch } } : symbol),
    })),
  }));
  return <>
    <Field label="Label"><input type="text" defaultValue={String(properties['label'] ?? 'Region')} onBlur={(event) => update({ label: event.target.value })} /></Field>
    <Field label="Fill"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(String(properties['fill'] ?? '')) ? String(properties['fill']) : '#e2e8f0'} onChange={(event) => update({ fill: event.target.value })} /></Field>
    <Field label="Opacity"><input type="number" min="0" max="1" step="0.05" defaultValue={Number(properties['opacity'] ?? 0.18)} onBlur={(event) => update({ opacity: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} /></Field>
    <Field label="Border"><select defaultValue={String(properties['border'] ?? 'dashed')} onChange={(event) => update({ border: event.target.value })}><option value="none">None</option><option value="solid">Solid</option><option value="dashed">Dashed</option></select></Field>
    <Field label="Border Color"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(String(properties['color'] ?? '')) ? String(properties['color']) : '#94a3b8'} onChange={(event) => update({ color: event.target.value })} /></Field>
    <Field label="Border Width"><input type="number" min="0" step="0.5" defaultValue={Number(properties['strokeWidth'] ?? 1.6)} onBlur={(event) => update({ strokeWidth: Math.max(0, Number(event.target.value) || 0) })} /></Field>
  </>;
}

function SymbolTab({
  node,
  edit,
  onJumpToJson,
  isV2,
  onResizeSymbol,
  onRotateSymbol,
  editCircuitAt,
}: {
  node: LayoutNode;
  edit: InspectorProps['edit'];
  onJumpToJson: (node: LayoutNode) => void;
  isV2: boolean;
  onResizeSymbol: (id: string, rect: Rect) => void;
  onRotateSymbol: InspectorProps['onRotateSymbol'];
  editCircuitAt: InspectorProps['editCircuitAt'];
}) {
  // v2: Canvas drag/resize と全く同じ経路 (updateLayoutAt → layout.json) を通す。
  // aspect ratio 保持は今のところ v1 の constraint 専用の概念で、
  // `LayoutMutationOp` (layout.json 側) にはまだ対応するフィールドが無いため、
  // v2 では常に指定した width/height をそのまま適用する (維持/無視ボタンは v1 限定)。
  const applySizeV2 = (width: number, height: number) => {
    onResizeSymbol(node.id, { x: node.rect.x, y: node.rect.y, w: width, h: height });
  };
  const applySizeV1 = (width: number, height: number, aspectMode: 'preserve' | 'ignore') => {
    edit(
      '図形リサイズ',
      (current) => upsertConstraint(current, sizeConstraint(node.id, width, height, aspectMode)),
      `inspector:size:${node.id}`,
    );
  };
  const applySize = (width: number, height: number, aspectMode: 'preserve' | 'ignore') =>
    isV2 ? applySizeV2(width, height) : applySizeV1(width, height, aspectMode);

  return (
    <div className="inspector__body">
      <Field label="種別">Symbol</Field>
      <Field label="type">{node.symbol.type}</Field>
      <Field label="variant">{node.symbol.variant ?? '—'}</Field>
      <Field label="instanceName">{node.instanceName}</Field>
      <Field label="moduleName">{node.moduleName ?? '—'}</Field>
      <Field label="id">{node.id}</Field>
        <Field label="Position">{`x=${round(node.rect.x)}, y=${round(node.rect.y)}`}</Field>
      <Field label="回転">
        <button type="button" onClick={() => onRotateSymbol(node.id, -90)}>↺</button>
        <button type="button" onClick={() => onRotateSymbol(node.id, 90)}>↻</button>
      </Field>
      {node.symbol.type === 'constant' && <ConstantFields node={node} editCircuitAt={editCircuitAt} />}
      {node.symbol.type === 'region' && <RegionFields node={node} editCircuitAt={editCircuitAt} />}
      {isResizableSymbolType(node.symbol.type, node.symbol.variant) ? (
        <Field label="Size">
          <span>
            <input
              type="number"
              className="inspector__number"
              defaultValue={round(node.rect.w)}
              key={`w-${node.id}-${round(node.rect.w)}`}
              onBlur={(e) => {
                const w = parseFloat(e.target.value);
                if (Number.isFinite(w) && w > 0) applySize(w, node.rect.h, 'ignore');
              }}
            />
            {' × '}
            <input
              type="number"
              className="inspector__number"
              defaultValue={round(node.rect.h)}
              key={`h-${node.id}-${round(node.rect.h)}`}
              onBlur={(e) => {
                const h = parseFloat(e.target.value);
                if (Number.isFinite(h) && h > 0) applySize(node.rect.w, h, 'ignore');
              }}
            />
          </span>
        </Field>
      ) : (
        // 標準回路 Symbol は固定サイズ (Codexレビュー P0-4)。Canvas に resize handle
        // が出ないのと同じ判定 (isResizableSymbolType) を使い、Inspector からだけ
        // サイズを変えられてしまう抜け道を塞ぐ。
        <Field label="Size">
          {`w=${round(node.rect.w)}, h=${round(node.rect.h)} (固定サイズ)`}
        </Field>
      )}
      {!isResizableSymbolType(node.symbol.type, node.symbol.variant) ? null : isV2 ? (
        <Field label="Aspect Ratio">v2 では未対応 (layout.json に対応するフィールドが無い)</Field>
      ) : (
        <Field label="Aspect Ratio">
          <button type="button" onClick={() => applySize(node.rect.w, node.rect.h, 'preserve')}>
            維持
          </button>
          <button type="button" onClick={() => applySize(node.rect.w, node.rect.h, 'ignore')}>
            無視
          </button>
        </Field>
      )}
      <Field label="Port">
        {[...node.ports.values()].map((p) => `${p.port.name} (${p.port.direction})`).join(', ') || '—'}
      </Field>
      {isV2 && <SymbolStyleFields symbolId={node.id} symbolType={node.symbol.type} />}
      <button type="button" onClick={() => onJumpToJson(node)}>
        JSONへ
      </button>
    </div>
  );
}

/**
 * Style Inspector (Phase 11 §11.4)。v2 project の diagram.css のみを対象にする
 * (v1 は既存の JSON エディタで drawing-defaults を直接編集する経路のままにし、
 * GUI 専用の別 Style 編集ロジックを増やさない)。
 *
 * ここで編集できるのは "Fill" のみ (実装調査 §11.0/§11.1 で判明した、実際に
 * Production で機能するプロパティに絞った結果)。Stroke/Stroke-width は
 * 一部の Symbol Type (ff/mux/memory/logic 系) では Type 単位に分離できたが、
 * 複合図形 (cdc/clock/arithmetic/structural/edge-detector) は今も全 Type 共通の
 * 1本の輪郭色のまま (`compile.ts`/`SymbolStyle.strokes` 参照) — Symbol Type ごとに
 * 挙動が変わる UI をここで出すと分かりにくいため、意図的に見送っている。
 *
 * Instance 単位 (`#id`) の Style Rule は、以前は Parser/Cascade/Serializer までは
 * 通っても `compileToDrawingJson` が明示的にスキップしていて描画に一切反映されない
 * Orphan だった (Phase 11 §11.0 監査で発見)。`compile.ts` の
 * `applyInstanceStyleOverrides` (→ `drawing.symbolOverrides[id]`) と `layout.ts` の
 * `styleOverrideFor` を追加して解消したので、ここでは「選択中の 1 個体だけ」
 * (`#id` selector) と「同じ Type 全体」(`symbol[type=...]`) の両方を選べるようにする。
 */
function SymbolStyleFields({ symbolId, symbolType }: { symbolId: string; symbolType: string }) {
  const styleFilePath = useDocumentStore((s) => s.styleFilePath);
  const updateStyleAt = useDocumentStore((s) => s.updateStyleAt);
  const loaded = useDocumentStore((s) => s.loaded);

  if (!styleFilePath) return null;

  const symbols = loaded?.resolved.drawing.symbols as { fills?: Record<string, string> } | undefined;
  const category = FILL_CATEGORY[symbolType] ?? symbolType;
  const overrides = loaded?.resolved.drawing.symbolOverrides as
    | Record<string, { fill?: string }>
    | undefined;
  const instanceFill = overrides?.[symbolId]?.fill;
  const typeFill = symbols?.fills?.[category] ?? '#ffffff';
  const currentFill = instanceFill ?? typeFill;

  return (
    <>
      <Field label={instanceFill ? 'Fill (この Symbol のみ、上書き中)' : 'Fill'}>
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(currentFill) ? currentFill : '#ffffff'}
          onChange={(e) => {
            void updateStyleAt(`Fill 変更 (この Symbol のみ)`, [
              { selector: `#${symbolId}`, declarations: { fill: e.target.value } },
            ]);
          }}
          title="この Symbol インスタンスだけの Fill (#id selector)"
        />
      </Field>
      <Field label={`Fill (type="${symbolType}" 全体)`}>
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(typeFill) ? typeFill : '#ffffff'}
          onChange={(e) => {
            void updateStyleAt(`Fill 変更 (${symbolType} 全体)`, [
              { selector: `symbol[type="${symbolType}"]`, declarations: { fill: e.target.value } },
            ]);
          }}
          title="同じ type の Symbol 全体の既定 Fill"
        />
      </Field>
    </>
  );
}

/**
 * v1 の align/distribute は宣言的な `ConstraintJson` (`drawing.layoutConstraints`、
 * ソルバーが実際の座標を導出する) で、`layout.json` (v2) には対応する型が無い
 * (move/resize=具体的な座標そのものを持つだけで、宣言的な制約という概念が無い)。
 *
 * v2 では宣言的な制約を追加するのではなく、Canvas drag/resize と同じ発想で
 * 「今の座標 (`node.rect`) から目標座標を GUI 側で計算し、`updateLayoutAt` (move/resize) で
 * 具体的な座標として書き込む」方式にする — v1 のように後から再計算され続ける制約では
 * ないが、layout.json が「配置結果を正本にする」v2 の設計そのものと一致する。
 * これらは ONE-SHOT 操作であり、適用後に座標が再計算されることは無い。
 */
export function alignMoves(nodes: readonly LayoutNode[], alignment: string): { entityId: string; x: number; y: number }[] {
  const xs = nodes.map((n) => n.rect.x);
  const ys = nodes.map((n) => n.rect.y);
  const rights = nodes.map((n) => n.rect.x + n.rect.w);
  const bottoms = nodes.map((n) => n.rect.y + n.rect.h);
  const minX = Math.min(...xs);
  const maxRight = Math.max(...rights);
  const minY = Math.min(...ys);
  const maxBottom = Math.max(...bottoms);
  const centerX = (minX + maxRight) / 2;
  const centerY = (minY + maxBottom) / 2;

  return nodes.map((n) => {
    switch (alignment) {
      case 'left':
        return { entityId: n.id, x: minX, y: n.rect.y };
      case 'right':
        return { entityId: n.id, x: maxRight - n.rect.w, y: n.rect.y };
      case 'horizontal-center':
        return { entityId: n.id, x: centerX - n.rect.w / 2, y: n.rect.y };
      case 'top':
        return { entityId: n.id, x: n.rect.x, y: minY };
      case 'bottom':
        return { entityId: n.id, x: n.rect.x, y: maxBottom - n.rect.h };
      case 'vertical-center':
      default:
        return { entityId: n.id, x: n.rect.x, y: centerY - n.rect.h / 2 };
    }
  });
}

export function distributeMoves(
  nodes: readonly LayoutNode[],
  axis: 'horizontal' | 'vertical',
): { entityId: string; x: number; y: number }[] {
  if (nodes.length < 3) return nodes.map((n) => ({ entityId: n.id, x: n.rect.x, y: n.rect.y }));

  // Sort by position (not selection order) to compute gap-based distribution
  const positionOf = (n: LayoutNode) => axis === 'horizontal' ? n.rect.x : n.rect.y;
  const sizeOf = (n: LayoutNode) => axis === 'horizontal' ? n.rect.w : n.rect.h;

  const sorted = [...nodes].sort((a, b) => positionOf(a) - positionOf(b));

  // Compute gap-based spacing: bounding-box edges (not center-to-center)
  // First edge starts at sorted[0].pos, last edge ends at sorted[last].pos + sorted[last].size
  // Interior entities get equal gap spacing between their trailing edge and next entity's leading edge
  const firstPos = positionOf(sorted[0]!);
  const lastStart = positionOf(sorted[sorted.length - 1]!);
  const lastSize = sizeOf(sorted[sorted.length - 1]!);
  const lastEnd = lastStart + lastSize;

  // Total available space = (lastEnd) - (firstPos) - sum of all sizes
  const totalSize = sorted.reduce((sum, n) => sum + sizeOf(n), 0);
  const totalAvailableSpace = lastEnd - firstPos - totalSize;
  const gapCount = sorted.length - 1;
  const gapSize = totalAvailableSpace / gapCount;

  let currentPos = firstPos;
  return sorted.map((n) => {
    const result = axis === 'horizontal'
      ? { entityId: n.id, x: currentPos, y: n.rect.y }
      : { entityId: n.id, x: n.rect.x, y: currentPos };
    currentPos += sizeOf(n) + gapSize;
    return result;
  });
}

/**
 * Match size operations (v2 one-shot: compute concrete sizes based on reference entity).
 * Reference entity is always nodes[0] (first in selection order, which matches flat's original order).
 * This is a ONE-SHOT operation: apply once via updateLayoutAt, not a persistent constraint.
 */
export function matchSizeOps(
  nodes: readonly LayoutNode[],
  mode: 'width' | 'height' | 'both',
): { entityId: string; width: number; height: number }[] {
  if (nodes.length === 0) return [];
  const reference = nodes[0]!;
  return nodes.map((n) => ({
    entityId: n.id,
    width: mode === 'height' ? n.rect.w : reference.rect.w,
    height: mode === 'width' ? n.rect.h : reference.rect.h,
  }));
}

function MultiSelectTab({
  nodes,
}: {
  nodes: readonly LayoutNode[];
}) {
  return (
    <div className="inspector__body">
      <Field label="種別">{`複数選択 (${nodes.length} 件)`}</Field>
      <div style={{ color: 'var(--muted)', fontSize: '12px' }}>
        リボンの「整列・均等配置」グループで整列・配置・サイズ調整を行います。
      </div>
    </div>
  );
}

function presentationLabel(mode: ModulePresentationMode): string {
  switch (mode) {
    case 'collapsed':
      return '畳む';
    case 'expanded':
      return '展開';
    case 'expanded-depth':
      return '深さ指定';
    case 'inline':
      return 'インライン';
    case 'blackbox':
      return 'ブラックボックス';
  }
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
