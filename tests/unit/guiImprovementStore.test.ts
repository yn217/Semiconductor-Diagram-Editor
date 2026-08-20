import { beforeEach, describe, expect, it } from 'vitest';

import type { FileReader } from '../../src/core/document/load';
import { moveSymbolsToModule } from '../../src/interaction/hierarchyMove';
import { useDocumentStore } from '../../src/state/documentStore';

const files: Record<string, string> = {
  'project.json': JSON.stringify({
    format: 'semiconductor-diagram-project',
    version: '2.0',
    circuits: ['./circuit.json'],
    stylesheets: ['./diagram.css'],
    layout: './layout.json',
    topModule: 'top',
  }),
  'circuit.json': JSON.stringify({
    topModule: 'top',
    moduleDefinitions: [
      { moduleName: 'top', ports: [], symbols: [{ id: 'a', type: 'ff', instanceName: 'u_a' }], nets: [] },
      { moduleName: 'child', ports: [], symbols: [], nets: [] },
    ],
  }),
  'diagram.css': 'symbol[type="ff"] { fill: #ffffff; }\n',
  'layout.json': '{}\n',
};

const read: FileReader = async (path) => {
  const text = files[path];
  if (text === undefined) throw new Error(`missing ${path}`);
  return text;
};

describe('folder未接続v2 sampleの編集', () => {
  beforeEach(async () => {
    await useDocumentStore.getState().open('project.json', read);
  });

  it('CSS ApplyとUndo/RedoをfileOverlay経由で反映する', async () => {
    await useDocumentStore.getState().updateStyleAt('CSS編集', [
      { selector: 'symbol[type="ff"]', declarations: { fill: '#ff00ff' } },
    ]);
    expect(useDocumentStore.getState().fileOverlay['diagram.css']).toContain('#ff00ff');
    await useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().fileOverlay['diagram.css']).toBeUndefined();
    await useDocumentStore.getState().redo();
    expect(useDocumentStore.getState().fileOverlay['diagram.css']).toContain('#ff00ff');
  });

  it('Hierarchy Moveをsource circuit overlayへ保存し、Undo 1回で戻す', async () => {
    await useDocumentStore.getState().editCircuitAt(
      '階層移動',
      (current) => {
        const result = moveSymbolsToModule(current, ['a'], 'child');
        return result.ok ? result.circuit : current;
      },
      [{ op: 'move', entityId: 'a', x: 120, y: 80 }],
    );
    const overlay = useDocumentStore.getState().fileOverlay['circuit.json'];
    expect(overlay).toContain('"moduleName": "child"');
    expect(useDocumentStore.getState().loaded?.model.modules.get('child')?.symbols.map((s) => s.id)).toEqual(['a']);
    expect(useDocumentStore.getState().fileOverlay['layout.json']).toContain('120');
    expect(useDocumentStore.getState().history.past).toHaveLength(1);

    await useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().loaded?.model.modules.get('top')?.symbols.map((s) => s.id)).toEqual(['a']);
    await useDocumentStore.getState().redo();
    expect(useDocumentStore.getState().loaded?.model.modules.get('child')?.symbols.map((s) => s.id)).toEqual(['a']);
  });
});
