/**
 * Right side panel with tabbed layout (階層/Inspector/CDC/Problems).
 *
 * This is a pure view-state wrapper that doesn't touch documentStore.
 * Tab state is local and ephemeral (not persisted).
 *
 * Only the active tab's content is rendered to avoid wasted work in inactive tabs.
 */

import { useEffect, useRef, useState } from 'react';
import type { LayoutNode } from '../core/layout/types';
import type { CircuitJson, UserOverridesJson, Rect, DrawingJson, DrawingLayerJson } from '../core/model/types';
import type { LoadedProject } from '../core/document/load';
import type { DiagramResult } from './useDiagramLayout';
import { HierarchyPanel, type HierarchyPanelProps } from './HierarchyPanel';
import { Inspector } from './Inspector';
import { CdcPanel } from './CdcPanel';
import { ProblemsPanel } from './ProblemsPanel';

type TabId = 'hierarchy' | 'layers' | 'inspector' | 'cdc' | 'problems';

export interface SidePanelTabsProps {
  loaded: LoadedProject | undefined;
  rootModule: string | undefined;
  drillPast: (string | undefined)[];
  drillFuture: (string | undefined)[];
  navigateRoot: (next: string | undefined) => void;
  goBack: () => void;
  goForward: () => void;
  goToParent: () => void;
  focusRoot: string | undefined;
  setFocusRoot: (path: string | undefined) => void;
  presentationOverrides: Record<string, string>;
  setPresentationOverrides: (fn: (prev: Record<string, string>) => Record<string, string>) => void;
  selection: ReadonlySet<string>;
  select: (id: string, additive: boolean, alt?: boolean) => void;
  flat: readonly LayoutNode[];
  edit: (label: string, mutate: (current: UserOverridesJson) => UserOverridesJson, mergeKey?: string) => void;
  jumpToJson: (node: LayoutNode) => void;
  isV2: boolean;
  onResizeSymbol: (id: string, rect: Rect) => void;
  diagram: DiagramResult | undefined;
  selectAndReveal: (entityId: string) => void;
  hierarchyDrag?: HierarchyPanelProps['hierarchyDrag'];
  onHierarchyDragStart?: HierarchyPanelProps['onHierarchyDragStart'];
  onHierarchyDragTarget?: HierarchyPanelProps['onHierarchyDragTarget'];
  onHierarchyDrop?: HierarchyPanelProps['onHierarchyDrop'];
  onHierarchyDragEnd?: HierarchyPanelProps['onHierarchyDragEnd'];
  drawing: Partial<DrawingJson> | undefined;
  editDrawing: (label: string, mutate: (current: DrawingJson) => DrawingJson) => void;
  circuit: CircuitJson | undefined;
  editCircuitAt: (label: string, mutate: (current: CircuitJson) => CircuitJson) => void;
  onRotateSymbol: (id: string, delta: 90 | -90) => void;
}

export function SidePanelTabs({
  loaded,
  rootModule,
  drillPast,
  drillFuture,
  navigateRoot,
  goBack,
  goForward,
  goToParent,
  focusRoot,
  setFocusRoot,
  presentationOverrides,
  setPresentationOverrides,
  selection,
  select,
  flat,
  edit,
  jumpToJson,
  isV2,
  onResizeSymbol,
  diagram,
  selectAndReveal,
  hierarchyDrag,
  onHierarchyDragStart,
  onHierarchyDragTarget,
  onHierarchyDrop,
  onHierarchyDragEnd,
  drawing,
  editDrawing,
  circuit,
  editCircuitAt,
  onRotateSymbol,
}: SidePanelTabsProps) {
  const [activeTab, setActiveTab] = useState<TabId>('hierarchy');

  return (
    <aside className="workspace__side">
      <div className="side-tabs">
        <button
          className={`side-tab ${activeTab === 'layers' ? 'side-tab--active' : ''}`}
          onClick={() => setActiveTab('layers')}
        >
          Layers
        </button>
        <button
          className={`side-tab ${activeTab === 'hierarchy' ? 'side-tab--active' : ''}`}
          onClick={() => setActiveTab('hierarchy')}
        >
          階層
        </button>
        <button
          className={`side-tab ${activeTab === 'inspector' ? 'side-tab--active' : ''}`}
          onClick={() => setActiveTab('inspector')}
        >
          Inspector
        </button>
        <button
          className={`side-tab ${activeTab === 'cdc' ? 'side-tab--active' : ''}`}
          onClick={() => setActiveTab('cdc')}
        >
          CDC
        </button>
        <button
          className={`side-tab ${activeTab === 'problems' ? 'side-tab--active' : ''}`}
          onClick={() => setActiveTab('problems')}
        >
          Problems
        </button>
      </div>

      <div className="side-tab-content">
        {activeTab === 'layers' && <LayersPanel drawing={drawing} editDrawing={editDrawing} selection={selection} />}
        {activeTab === 'hierarchy' && loaded && (
          <HierarchyPanel
            model={loaded.model}
            rootModule={rootModule ?? loaded.model.topModule}
            onDrillDown={(instancePath) =>
              navigateRoot(instancePath === loaded.model.topModule ? undefined : instancePath)
            }
            canGoBack={drillPast.length > 0}
            canGoForward={drillFuture.length > 0}
            onGoBack={goBack}
            onGoForward={goForward}
            onParent={goToParent}
            focusRoot={focusRoot}
            onSetFocus={setFocusRoot}
            presentationOverrides={presentationOverrides}
            onPresentationChange={(id, mode) =>
              setPresentationOverrides((prev) => ({ ...prev, [id]: mode }))
            }
            selection={selection}
            onSelect={select}
            hierarchyDrag={hierarchyDrag}
            onHierarchyDragStart={onHierarchyDragStart}
            onHierarchyDragTarget={onHierarchyDragTarget}
            onHierarchyDrop={onHierarchyDrop}
            onHierarchyDragEnd={onHierarchyDragEnd}
          />
        )}

        {activeTab === 'inspector' && (
          <Inspector
            selection={selection}
            flat={flat}
            presentationOverrides={presentationOverrides}
            onPresentationChange={(id, mode) =>
              setPresentationOverrides((prev) => ({ ...prev, [id]: mode }))
            }
            edit={edit}
            onJumpToJson={jumpToJson}
            isV2={isV2}
            onResizeSymbol={onResizeSymbol}
            circuit={circuit}
            editCircuitAt={editCircuitAt}
            onRotateSymbol={onRotateSymbol}
          />
        )}

        {activeTab === 'cdc' && diagram && (
          <CdcPanel
            findings={diagram.cdc.findings}
            checked={diagram.cdc.checked}
            waived={diagram.cdc.waived}
            edit={edit}
          />
        )}

        {activeTab === 'problems' && diagram && (
          <ProblemsPanel
            issues={diagram.issues}
            qualityDiagnostics={diagram.qualityDiagnostics}
            selection={selection}
            onSelectEntity={selectAndReveal}
            onDrillDown={(moduleName) => {
              navigateRoot(moduleName === loaded?.model.topModule ? undefined : moduleName);
            }}
          />
        )}
      </div>
    </aside>
  );
}

function LayersPanel({ drawing, editDrawing, selection }: Pick<SidePanelTabsProps, 'drawing' | 'editDrawing' | 'selection'>) {
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [editingIds, setEditingIds] = useState<Set<string>>(new Set());
  const cancelRename = useRef(new Set<string>());
  const explicitLayers = drawing?.layers ?? [];
  const layers = [...(explicitLayers.length > 0 ? explicitLayers : [{ id: 'default', name: 'Default', order: 1, visible: true, locked: false, type: 'layer' as const }])].sort((a, b) => b.order - a.order);
  const activeLayerId = drawing?.activeLayerId && layers.some((layer) => layer.id === drawing.activeLayerId) ? drawing.activeLayerId : 'default';
  const selectedIds = [...selection];
  const selectedLayerIds = new Set(selectedIds.flatMap((id) => drawing?.symbolPlacements?.filter((placement) => (placement.instanceId ?? placement.id) === id).map((placement) => placement.layerId ?? 'default') ?? []));
  const selectedLayerText = selectedLayerIds.size > 0 ? [...selectedLayerIds].map((id) => layers.find((layer) => layer.id === id)?.name ?? id).join(', ') : '—';
  const groups = layers.filter((layer) => layer.type === 'group');
  const updateLayer = (id: string, patch: Partial<DrawingLayerJson>) => editDrawing('Layer property change', (current) => ({ ...current, layers: (current.layers ?? []).map((layer) => layer.id === id ? { ...layer, ...patch } : layer) }));
  const commitLayerName = (id: string, rawName: string) => {
    if (cancelRename.current.delete(id)) return;
    const name = rawName.trim();
    const source = layers.find((layer) => layer.id === id);
    const duplicate = layers.some((layer) => layer.id !== id && layer.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
    setDraftNames((current) => { const next = { ...current }; delete next[id]; return next; });
    if (!source || !name || duplicate || name === source.name) return;
    editDrawing('Rename drawing layer', (current) => ({ ...current, layers: (current.layers ?? []).map((layer) => layer.id === id ? { ...layer, name } : layer) }));
  };
  const beginRename = (id: string) => setEditingIds((current) => new Set(current).add(id));
  const finishRename = (id: string, value: string) => {
    commitLayerName(id, value);
    setEditingIds((current) => { const next = new Set(current); next.delete(id); return next; });
  };
  const cancelRenameEdit = (id: string) => {
    cancelRename.current.add(id);
    setDraftNames((current) => { const next = { ...current }; delete next[id]; return next; });
    setEditingIds((current) => { const next = new Set(current); next.delete(id); return next; });
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F2') return;
      const target = layers.find((layer) => layer.id === activeLayerId);
      if (!target) return;
      event.preventDefault();
      beginRename(target.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeLayerId, layers]);
  const addLayer = () => editDrawing('Add drawing layer', (current) => ({ ...current, layers: [...(current.layers ?? []), { id: `layer_${Date.now()}`, name: 'New Layer', order: (current.layers ?? []).length + 1, visible: true, locked: false, type: 'layer' }] }));
  const addGroup = () => editDrawing('Add drawing layer group', (current) => ({ ...current, layers: [...(current.layers ?? []), { id: `group_${Date.now()}`, name: 'New Group', order: (current.layers ?? []).length + 1, visible: true, locked: false, type: 'group' }] }));
  const moveLayer = (id: string, delta: number) => editDrawing('Reorder drawing layers', (current) => { const list = [...(current.layers ?? [])].sort((a, b) => a.order - b.order); const index = list.findIndex((layer) => layer.id === id); const next = index + delta; if (index < 0 || next < 0 || next >= list.length) return current; [list[index], list[next]] = [list[next]!, list[index]!]; return { ...current, layers: list.map((layer, i) => ({ ...layer, order: i + 1 })) }; });
  const duplicateLayer = (id: string) => editDrawing('Duplicate drawing layer', (current) => { const source = (current.layers ?? []).find((layer) => layer.id === id); if (!source) return current; return { ...current, layers: [...(current.layers ?? []), { ...source, id: `${source.id}_copy_${Date.now()}`, name: `${source.name} Copy`, order: (current.layers ?? []).length + 1 }] }; });
  const deleteLayer = (id: string) => editDrawing('Delete drawing layer', (current) => { const hasChildren = (current.layers ?? []).some((layer) => layer.parentId === id); if (hasChildren) return current; return { ...current, layers: (current.layers ?? []).filter((layer) => layer.id !== id) }; });
  return <section className="layers-panel"><div className="layers-panel__toolbar"><strong>Drawing Layers</strong><span className="layers-panel__current">Current Layer: {layers.find((layer) => layer.id === activeLayerId)?.name ?? 'Default'}</span><button type="button" onClick={addLayer} title="新規Layer">＋ Layer</button><button type="button" onClick={addGroup} title="新規Group">＋ Group</button></div><div className="layers-panel__selection">Selected object layer: {selectedLayerText}</div>{layers.map((layer) => <div className={`layers-panel__row${layer.id === activeLayerId ? ' is-active' : ''}`} key={layer.id} style={{ paddingLeft: layer.parentId ? 18 : 0 }} onClick={() => editDrawing('Set active drawing layer', (current) => ({ ...current, activeLayerId: layer.id, layers: current.layers?.length ? current.layers : layers }))}><button type="button" title="Current layer" aria-label={`${layer.name} active layer`} onClick={(event) => { event.stopPropagation(); editDrawing('Set active drawing layer', (current) => ({ ...current, activeLayerId: layer.id, layers: current.layers?.length ? current.layers : layers })); }}>{layer.id === activeLayerId ? '◉' : '○'}</button><span title={layer.type === 'group' ? 'Layer Group' : 'Layer'}>{layer.type === 'group' ? '▾' : '▪'}</span><button type="button" title="表示/非表示" onClick={(e) => { e.stopPropagation(); updateLayer(layer.id, { visible: layer.visible === false }); }}>{layer.visible === false ? '○' : '●'}</button><button type="button" title="編集ロック" onClick={(e) => { e.stopPropagation(); updateLayer(layer.id, { locked: !layer.locked }); }}>{layer.locked ? '🔒' : '🔓'}</button>{editingIds.has(layer.id) ? <input autoFocus aria-label={`${layer.name} name`} value={draftNames[layer.id] ?? layer.name} onChange={(e) => setDraftNames((current) => ({ ...current, [layer.id]: e.target.value }))} onBlur={(e) => finishRename(layer.id, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finishRename(layer.id, e.currentTarget.value); } if (e.key === 'Escape') { e.preventDefault(); cancelRenameEdit(layer.id); } }} /> : <button type="button" className="layers-panel__name" title="ダブルクリックまたはF2で名前変更" onDoubleClick={(e) => { e.stopPropagation(); beginRename(layer.id); }}>{layer.name}</button>}<button type="button" title="名前変更" aria-label={`${layer.name} rename`} onClick={(e) => { e.stopPropagation(); beginRename(layer.id); }}>✎</button>{layer.type !== 'group' && <select aria-label={`${layer.name} parent group`} value={layer.parentId ?? ''} onClick={(e) => e.stopPropagation()} onChange={(e) => updateLayer(layer.id, { parentId: e.target.value || undefined })}><option value="">No Group</option>{groups.filter((group) => group.id !== layer.id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select>}<button type="button" onClick={(e) => { e.stopPropagation(); duplicateLayer(layer.id); }} title="複製">⧉</button><button type="button" disabled={layer.id === 'default' || layers.length <= 1} onClick={(e) => { e.stopPropagation(); deleteLayer(layer.id); }} title="削除">×</button><button type="button" onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, 1); }} title="前面へ">▲</button><button type="button" onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, -1); }} title="背面へ">▼</button></div>)}</section>;
}
