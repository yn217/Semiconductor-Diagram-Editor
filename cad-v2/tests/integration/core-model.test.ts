import { describe, expect, it } from 'vitest';
import {
  CoreValidationError, buildModuleConnectivityIndex, createEmptyCadDocument, loadCadDocument,
  parentInstancePath, resolveInstancePath, resolveSymbolStyle, saveCadDocument, validateCadDocument,
} from '../../packages/core/src/index';
import { createHierarchyDocument } from '../fixtures/core/hierarchy-document';

describe('headless CAD Core model', () => {
  it('creates a structurally and semantically valid empty document', () => {
    const document = createEmptyCadDocument({ documentId: 'doc_empty', documentName: 'Empty', topModuleId: 'mod_top', topModuleName: 'top' });
    expect(validateCadDocument(document)).toEqual([]);
    expect(document.modules.mod_top?.frame.size).toEqual({ width: 1200, height: 800 });
  });

  it('round-trips IDs, geometry, connectivity, styles and hierarchy headlessly', () => {
    const source = createHierarchyDocument();
    const restored = loadCadDocument(saveCadDocument(source));
    expect(restored).toEqual(source);
    expect(restored.modules.mod_top?.symbols.sym_source?.position).toEqual({ x: 160, y: 80 });
    expect(restored.modules.mod_top?.nets.net_data?.portIds).toEqual(['port_src_out', 'port_dst_in']);
    expect(restored.styles.overrides.style_source?.fillColor).toBe('#ddeeff');
    expect(restored.modules.mod_top?.instances.inst_child_b?.moduleId).toBe('mod_child');
  });

  it('uses instance ID paths so duplicate instances of one module remain distinct', () => {
    const document = createHierarchyDocument();
    const first = resolveInstancePath(document, ['inst_child_a']);
    const second = resolveInstancePath(document, ['inst_child_b']);
    expect(first.module.id).toBe('mod_child');
    expect(second.module.id).toBe('mod_child');
    expect(first.instancePath).not.toEqual(second.instancePath);
    expect(first.instances[0]?.name).toBe('u_child_a');
    expect(second.instances[0]?.name).toBe('u_child_b');
    expect(parentInstancePath(second.instancePath)).toEqual([]);
  });

  it('builds a derived connectivity index without adding it to persistent state', () => {
    const document = createHierarchyDocument();
    const index = buildModuleConnectivityIndex(document, 'mod_top');
    expect(index.netToPortIds.get('net_data')).toEqual(['port_src_out', 'port_dst_in']);
    expect(index.portToNetIds.get('port_src_out')).toEqual(['net_data']);
    expect('connectivityIndex' in document).toBe(false);
  });

  it('resolves typed styles in built-in/global/type/instance order', () => {
    const document = createHierarchyDocument();
    const symbol = document.modules.mod_top?.symbols.sym_source;
    expect(symbol).toBeDefined();
    expect(resolveSymbolStyle(document, symbol!)).toMatchObject({
      strokeColor: '#1f2937', strokeWidth: 2, textColor: '#222222', fillColor: '#ddeeff', opacity: 0.8,
    });
  });

  it('reports broken references and rejects invalid documents', () => {
    const source = createHierarchyDocument();
    const invalid = {
      ...source,
      modules: {
        ...source.modules,
        mod_top: {
          ...source.modules.mod_top!,
          nets: { net_data: { ...source.modules.mod_top!.nets.net_data!, portIds: ['port_missing'], junctionIds: ['junction_missing'] } },
          instances: { ...source.modules.mod_top!.instances, inst_broken: { id: 'inst_broken', name: 'broken', moduleId: 'mod_missing', position: { x: 0, y: 0 }, size: { width: 10, height: 10 }, rotation: 0 as const } }
        }
      }
    };
    expect(validateCadDocument(invalid).map(({ code }) => code)).toEqual(expect.arrayContaining([
      'PORT_REFERENCE_NOT_FOUND', 'JUNCTION_REFERENCE_NOT_FOUND', 'MODULE_REFERENCE_NOT_FOUND',
    ]));
    expect(() => saveCadDocument(invalid)).toThrow(CoreValidationError);
  });

  it('detects recursive module graphs and globally duplicated stable IDs', () => {
    const source = createHierarchyDocument();
    const invalid = {
      ...source,
      modules: {
        ...source.modules,
        mod_child: {
          ...source.modules.mod_child!,
          instances: {
            inst_recursive: { id: 'inst_recursive', name: 'recursive', moduleId: 'mod_child', position: { x: 0, y: 0 }, size: { width: 10, height: 10 }, rotation: 0 as const },
          },
          annotations: {
            sym_source: { id: 'sym_source', kind: 'note' as const, text: 'duplicate ID', position: { x: 0, y: 0 } },
          },
        },
      },
    };
    expect(validateCadDocument(invalid).map(({ code }) => code)).toEqual(expect.arrayContaining([
      'RECURSIVE_MODULE_INSTANTIATION', 'DUPLICATE_ENTITY_ID',
    ]));
  });

  it('keeps stable identity independent from display-name changes', () => {
    const source = createHierarchyDocument();
    const renamed = { ...source, modules: { ...source.modules, mod_top: { ...source.modules.mod_top!, name: 'renamed top' } } };
    expect(renamed.modules.mod_top.id).toBe(source.modules.mod_top?.id);
    expect(validateCadDocument(renamed)).toEqual([]);
  });
});
