import type { CadDocumentV1 } from '../../../packages/schema/src/index';

export function createHierarchyDocument(): CadDocumentV1 {
  return {
    formatVersion: 1,
    id: 'doc_hierarchy',
    name: 'Hierarchy fixture',
    topModuleId: 'mod_top',
    modules: {
      mod_top: {
        id: 'mod_top', name: 'top', frame: { position: { x: 0, y: 0 }, size: { width: 1200, height: 800 } },
        ports: {
          port_top_in: { id: 'port_top_in', name: 'in', direction: 'input', width: 8, owner: { kind: 'module', id: 'mod_top' }, position: { x: 0, y: 100 }, side: 'left' },
          port_src_out: { id: 'port_src_out', name: 'q', direction: 'output', width: 8, owner: { kind: 'symbol', id: 'sym_source' }, position: { x: 260, y: 120 }, side: 'right' },
          port_dst_in: { id: 'port_dst_in', name: 'd', direction: 'input', width: 8, owner: { kind: 'symbol', id: 'sym_sink' }, position: { x: 420, y: 120 }, side: 'left' }
        },
        symbols: {
          sym_source: { id: 'sym_source', name: 'source', symbolType: 'register', position: { x: 160, y: 80 }, size: { width: 100, height: 80 }, rotation: 0, portIds: ['port_src_out'], styleOverrideId: 'style_source' },
          sym_sink: { id: 'sym_sink', name: 'sink', symbolType: 'register', position: { x: 420, y: 80 }, size: { width: 100, height: 80 }, rotation: 0, portIds: ['port_dst_in'] }
        },
        instances: {
          inst_child_a: { id: 'inst_child_a', name: 'u_child_a', moduleId: 'mod_child', position: { x: 100, y: 300 }, size: { width: 300, height: 200 }, rotation: 0 },
          inst_child_b: { id: 'inst_child_b', name: 'u_child_b', moduleId: 'mod_child', position: { x: 500, y: 300 }, size: { width: 300, height: 200 }, rotation: 0 }
        },
        junctions: { junction_data: { id: 'junction_data', position: { x: 340, y: 120 } } },
        nets: { net_data: { id: 'net_data', name: 'data', portIds: ['port_src_out', 'port_dst_in'], junctionIds: ['junction_data'] } },
        constraints: { constraint_align: { id: 'constraint_align', kind: 'align-y', entityIds: ['sym_source', 'sym_sink'], parameters: {} } },
        annotations: { annotation_path: { id: 'annotation_path', kind: 'text', text: 'data path', position: { x: 300, y: 90 }, targetEntityId: 'net_data' } }
      },
      mod_child: {
        id: 'mod_child', name: 'child', frame: { position: { x: 0, y: 0 }, size: { width: 300, height: 200 } },
        ports: { port_child_in: { id: 'port_child_in', name: 'd', direction: 'input', width: 8, owner: { kind: 'module', id: 'mod_child' }, position: { x: 0, y: 80 }, side: 'left' } },
        symbols: {}, instances: {}, junctions: {}, nets: {}, constraints: {}, annotations: {}
      }
    },
    styles: {
      global: { strokeWidth: 2, textColor: '#222222' },
      symbolTypes: { register: { fillColor: '#eeeeff' } },
      overrides: { style_source: { id: 'style_source', fillColor: '#ddeeff', opacity: 0.8 } }
    },
    metadata: { project: 'phase-2' }
  };
}
