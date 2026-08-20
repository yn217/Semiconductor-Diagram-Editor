/**
 * Right side panel with tabbed layout (階層/Inspector/CDC/Problems).
 *
 * This is a pure view-state wrapper that doesn't touch documentStore.
 * Tab state is local and ephemeral (not persisted).
 *
 * Only the active tab's content is rendered to avoid wasted work in inactive tabs.
 */

import { useState } from 'react';
import type { LayoutNode } from '../core/layout/types';
import type { UserOverridesJson, Rect } from '../core/model/types';
import type { LoadedProject } from '../core/document/load';
import type { DiagramResult } from './useDiagramLayout';
import { HierarchyPanel, type HierarchyPanelProps } from './HierarchyPanel';
import { Inspector } from './Inspector';
import { CdcPanel } from './CdcPanel';
import { ProblemsPanel } from './ProblemsPanel';

type TabId = 'hierarchy' | 'inspector' | 'cdc' | 'problems';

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
}: SidePanelTabsProps) {
  const [activeTab, setActiveTab] = useState<TabId>('hierarchy');

  return (
    <aside className="workspace__side">
      <div className="side-tabs">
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
