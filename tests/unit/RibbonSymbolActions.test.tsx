// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Ribbon } from '../../src/ui/Ribbon';
import { EMPTY_HISTORY } from '../../src/state/history';

describe('Symbol Ribbon actions', () => {
  it('opens the Symbol Editor and does not expose a dead save command', () => {
    render(<Ribbon
      tool="select" setTool={() => {}} zoomIn={() => {}} zoomOut={() => {}} fitAll={() => {}}
      undo={() => {}} redo={() => {}} history={EMPTY_HISTORY} profile={undefined}
      editorMode="none" toggleEditorMode={() => {}} canShowCss={false}
      showSidePanel={false} toggleSidePanel={() => {}} sourceNavEnabled={false}
      toggleSourceNav={() => {}} onExportSvg={() => {}} onSaveCircuit={() => {}}
      onOpenProjectFolder={() => {}} onSaveProjectFolder={() => {}} isFolderBacked={false}
      hasPendingFolderChanges={false} selection={new Set()} flat={[]} edit={() => {}}
      updateLayoutAt={() => {}} isV2={false} viewPrefs={{ showGrid: true, snapToGrid: true, showGuides: true, snapToGuides: true, showRulers: true }}
      onToggleView={() => {}} guides={[]} onAddHorizontalGuide={() => {}}
      onAddVerticalGuide={() => {}} onDeleteGuide={() => {}} onDeleteAllGuides={() => {}}
    />);
    fireEvent.click(screen.getByRole('button', { name: 'シンボル' }));
    expect(screen.getByRole('link', { name: /Symbol Definition/ }).getAttribute('href')).toBe('#/symbol-editor');
    expect(screen.queryByRole('button', { name: '保存' })).toBeNull();
  });
});
