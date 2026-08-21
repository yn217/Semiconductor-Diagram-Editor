// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { IssueCollector } from '../../src/core/issues/issues';
import { buildSemanticModel } from '../../src/core/model/semantic';
import type { CircuitJson } from '../../src/core/model/types';
import { HierarchyPanel, type HierarchyPanelProps } from '../../src/ui/HierarchyPanel';

Element.prototype.scrollIntoView = vi.fn();

const model = buildSemanticModel(
  {
    topModule: 'top',
    moduleDefinitions: [
      {
        moduleName: 'top',
        ports: [],
        symbols: [
          { id: 'ff', type: 'ff', instanceName: 'u_ff' },
          { id: 'child-inst', type: 'module', instanceName: 'u_child', moduleName: 'child' },
        ],
        nets: [],
      },
      { moduleName: 'child', ports: [], symbols: [], nets: [] },
    ],
  } satisfies CircuitJson,
  new IssueCollector(),
);

function dataTransfer() {
  return {
    effectAllowed: 'none',
    dropEffect: 'none',
    setData: vi.fn(),
    getData: vi.fn(),
  };
}

describe('HierarchyPanel drag and drop', () => {
  it('Symbol rowからModule Instance行全体へDropできる', () => {
    const onDrop = vi.fn();

    function Harness() {
      const [drag, setDrag] = useState<HierarchyPanelProps['hierarchyDrag']>({ ids: [] });
      return (
        <HierarchyPanel
          model={model}
          rootModule="top"
          onDrillDown={vi.fn()}
          canGoBack={false}
          canGoForward={false}
          onGoBack={vi.fn()}
          onGoForward={vi.fn()}
          onParent={vi.fn()}
          focusRoot={undefined}
          onSetFocus={vi.fn()}
          presentationOverrides={{}}
          onPresentationChange={vi.fn()}
          selection={new Set()}
          hierarchyDrag={drag}
          onHierarchyDragStart={(ids) => setDrag({ ids })}
          onHierarchyDragTarget={(ids, targetModuleName) =>
            setDrag({ ids, targetModuleName, valid: true, message: 'valid' })
          }
          onHierarchyDrop={onDrop}
          onHierarchyDragEnd={() => setDrag({ ids: [] })}
        />
      );
    }

    const { container } = render(<Harness />);
    const source = screen.getByTitle('u_ff').closest('.tree__label');
    const target = container.querySelector('[data-module-drop-target="child"]');
    expect(source).not.toBeNull();
    expect(target).not.toBeNull();

    const transfer = dataTransfer();
    fireEvent.dragStart(source!, { dataTransfer: transfer });
    fireEvent.dragOver(target!, { dataTransfer: transfer });
    expect(target).toHaveClass('is-drop-target-valid');
    fireEvent.drop(target!, { dataTransfer: transfer });
    expect(onDrop).toHaveBeenCalledWith(['ff'], 'child');
  });
});
