/**
 * Geometry Engine types のテスト。
 *
 * 新しい共通型（ConnectionPin, SymbolGeometry, RenderScene）が
 * 正しく型チェックを通り、構築できることを検証する。
 *
 * @see src/core/symbols/types.ts (ConnectionPin, PortNormal)
 * @see src/core/layout/types.ts (SymbolGeometry, RenderScene)
 */

import { describe, it, expect } from 'vitest';
import type {
  ConnectionPin,
  PortNormal,
  PortAnchor,
} from '../../src/core/symbols/types';
import type {
  SymbolGeometry,
  RenderScene,
} from '../../src/core/layout/types';

describe('Geometry types', () => {
  describe('ConnectionPin type', () => {
    it('should construct a port without routing v2 fields', () => {
      const pin: ConnectionPin = {
        name: 'A',
        direction: 'input',
        side: 'left',
        at: { x: 10, y: 20 },
        role: 'signal',
      };
      expect(pin.name).toBe('A');
      expect(pin.normal).toBeUndefined();
      expect(pin.minimumLead).toBeUndefined();
    });

    it('should construct a port with routing v2 fields', () => {
      const pin: ConnectionPin = {
        name: 'B',
        direction: 'output',
        side: 'right',
        at: { x: 100, y: 50 },
        role: 'data',
        normal: { x: 1, y: 0 },
        minimumLead: 8,
      };
      expect(pin.name).toBe('B');
      expect(pin.normal).toEqual({ x: 1, y: 0 });
      expect(pin.minimumLead).toBe(8);
    });

    it('should allow partial routing v2 fields', () => {
      const pinWithNormalOnly: ConnectionPin = {
        name: 'C',
        direction: 'input',
        side: 'top',
        at: { x: 50, y: 0 },
        normal: { x: 0, y: -1 },
      };
      expect(pinWithNormalOnly.normal).toEqual({ x: 0, y: -1 });
      expect(pinWithNormalOnly.minimumLead).toBeUndefined();

      const pinWithLeadOnly: ConnectionPin = {
        name: 'D',
        direction: 'output',
        side: 'bottom',
        at: { x: 25, y: 100 },
        minimumLead: 5,
      };
      expect(pinWithLeadOnly.minimumLead).toBe(5);
      expect(pinWithLeadOnly.normal).toBeUndefined();
    });

    it('should support all PortAnchor fields', () => {
      const pin: ConnectionPin = {
        name: 'CLK',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 60 },
        role: 'clock',
        activeLevel: 'high',
        width: 1,
        label: 'Clock',
        labelHidden: false,
        normal: { x: -1, y: 0 },
        minimumLead: 6,
      };
      expect(pin.activeLevel).toBe('high');
      expect(pin.width).toBe(1);
      expect(pin.label).toBe('Clock');
      expect(pin.labelHidden).toBe(false);
      expect(pin.normal).toEqual({ x: -1, y: 0 });
      expect(pin.minimumLead).toBe(6);
    });
  });

  describe('PortNormal type', () => {
    it('should accept (-1, 0) vector', () => {
      const normal: PortNormal = { x: -1, y: 0 };
      expect(normal.x).toBe(-1);
      expect(normal.y).toBe(0);
    });

    it('should accept (1, 0) vector', () => {
      const normal: PortNormal = { x: 1, y: 0 };
      expect(normal.x).toBe(1);
      expect(normal.y).toBe(0);
    });

    it('should accept (0, -1) vector', () => {
      const normal: PortNormal = { x: 0, y: -1 };
      expect(normal.x).toBe(0);
      expect(normal.y).toBe(-1);
    });

    it('should accept (0, 1) vector', () => {
      const normal: PortNormal = { x: 0, y: 1 };
      expect(normal.x).toBe(0);
      expect(normal.y).toBe(1);
    });

    // Note: 型システムでは対角線や零ベクトルも受け入れるが、
    // runtime validator がそれらを拒否する。
    // ここではtype-level の構築テストのみ行う。
  });

  describe('SymbolGeometry type', () => {
    it('should construct minimal SymbolGeometry', () => {
      const geom: SymbolGeometry = {
        id: 'sym-1',
        bounds: { x: 0, y: 0, w: 100, h: 60 },
        fixedSize: false,
        ports: [],
        routingGeometryVersion: 1,
      };
      expect(geom.id).toBe('sym-1');
      expect(geom.bounds.w).toBe(100);
      expect(geom.ports).toHaveLength(0);
      expect(geom.routingGeometryVersion).toBe(1);
    });

    it('should construct SymbolGeometry with v2 ports', () => {
      const geom: SymbolGeometry = {
        id: 'mux-1',
        bounds: { x: 10, y: 20, w: 80, h: 50 },
        fixedSize: true,
        ports: [
          {
            name: 'IN',
            direction: 'input',
            side: 'left',
            at: { x: 10, y: 25 },
            normal: { x: -1, y: 0 },
            minimumLead: 5,
          },
          {
            name: 'OUT',
            direction: 'output',
            side: 'right',
            at: { x: 90, y: 25 },
            normal: { x: 1, y: 0 },
            minimumLead: 5,
          },
        ],
        routingGeometryVersion: 2,
      };
      expect(geom.ports).toHaveLength(2);
      expect(geom.routingGeometryVersion).toBe(2);
      expect(geom.ports[0]?.normal).toEqual({ x: -1, y: 0 });
    });

    it('should construct SymbolGeometry with optional fields', () => {
      const geom: SymbolGeometry = {
        id: 'sym-2',
        bounds: { x: 0, y: 0, w: 100, h: 60 },
        fixedSize: false,
        ports: [],
        routingGeometryVersion: 1,
        routingKeepout: { x: -5, y: -5, w: 110, h: 70 },
        selectionBounds: { x: -10, y: -10, w: 120, h: 80 },
        visualOutline: [{ kind: 'rect', rect: { x: 0, y: 0, w: 100, h: 60 } }],
        hitGeometry: [
          { kind: 'polygon', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }] },
        ],
      };
      expect(geom.routingKeepout).toBeDefined();
      if (geom.routingKeepout) {
        expect(geom.routingKeepout.w).toBe(110);
      }
      expect(geom.selectionBounds).toBeDefined();
      if (geom.selectionBounds) {
        expect(geom.selectionBounds.h).toBe(80);
      }
      expect(geom.visualOutline).toEqual([{ kind: 'rect', rect: { x: 0, y: 0, w: 100, h: 60 } }]);
    });
  });

  describe('RenderScene type', () => {
    it('should construct minimal RenderScene with empty symbols', () => {
      const scene: RenderScene = {
        symbols: [],
        nets: [],
      };
      expect(scene.symbols).toHaveLength(0);
      expect(scene.nets).toHaveLength(0);
    });

    it('should construct RenderScene with multiple symbols', () => {
      const scene: RenderScene = {
        symbols: [
          {
            id: 'sym-a',
            bounds: { x: 0, y: 0, w: 100, h: 60 },
            fixedSize: false,
            ports: [],
            routingGeometryVersion: 1,
          },
          {
            id: 'sym-b',
            bounds: { x: 150, y: 0, w: 80, h: 50 },
            fixedSize: true,
            ports: [
              {
                name: 'A',
                direction: 'input',
                side: 'left',
                at: { x: 150, y: 25 },
                normal: { x: -1, y: 0 },
                minimumLead: 4,
              },
            ],
            routingGeometryVersion: 2,
          },
        ],
        nets: [],
      };
      expect(scene.symbols).toHaveLength(2);
      expect(scene.symbols[1]?.routingGeometryVersion).toBe(2);
    });
  });

  describe('Type compatibility and inference', () => {
    it('PortAnchor should be assignable to ConnectionPin', () => {
      const anchor: PortAnchor = {
        name: 'Port1',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 0 },
      };
      const pin: ConnectionPin = anchor;
      expect(pin.name).toBe('Port1');
    });

    it('should enforce routingGeometryVersion as 1 | 2 (not optional)', () => {
      const geomV1: SymbolGeometry = {
        id: 'sym-v1',
        bounds: { x: 0, y: 0, w: 100, h: 60 },
        fixedSize: false,
        ports: [],
        routingGeometryVersion: 1,
      };
      expect(geomV1.routingGeometryVersion).toBe(1);

      const geomV2: SymbolGeometry = {
        id: 'sym-v2',
        bounds: { x: 0, y: 0, w: 100, h: 60 },
        fixedSize: false,
        ports: [],
        routingGeometryVersion: 2,
      };
      expect(geomV2.routingGeometryVersion).toBe(2);

      // Note: TypeScript would reject routingGeometryVersion: 3 or undefined at compile time
      // We verify the valid values here at runtime.
    });
  });
});
